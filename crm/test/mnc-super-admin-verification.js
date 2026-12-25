/**
 * Verification Suite: MNC-Grade Super Admin Workspace Transformation
 * Verifies:
 * 1. Super Admin navigation rail & subtab curation (tactical IC & operational views suppressed)
 * 2. Non-Super Admin roles (Sales Engineer, Branch Head, Service Engineer, Accounts, Production)
 *    are 100% preserved with zero regressions
 * 3. CTI auto-dialer and incoming screen pop suppression for Super Admin
 * 4. Attendance Executive Workforce Monitor (punch controls hidden for Super Admin, company totals computed)
 * 5. Setup & Administration View (#view-admin) decluttered (duplicate overviews and pilot feedback removed)
 * 6. Control Tower (#view-admintower) integrity preserved
 */

const fs = require('fs');
const path = require('path');

let totalTests = 0;
let passedTests = 0;

function assert(description, condition, expected, actual) {
  totalTests++;
  if (condition) {
    passedTests++;
    console.log(`PASS: ${description}`);
  } else {
    console.error(`FAIL: ${description} | Expected: ${expected} | Actual: ${actual}`);
  }
}

async function run() {
  console.log('--- STARTING MNC SUPER ADMIN WORKSPACE VERIFICATION ---');

  const htmlContent = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8').replace(/\r\n/g, '\n');
  const jsContent = fs.readFileSync(path.join(__dirname, '../public/js/app.js'), 'utf8').replace(/\r\n/g, '\n');

  // -------------------------------------------------------------------------
  // SECTION 1: CTI Auto-Dialer & Screen-Pop Suppression
  // -------------------------------------------------------------------------
  console.log('\n--- Section 1: CTI Telephony Suppression for Super Admin ---');
  assert('showIncomingCallPop suppresses popups for super_admin',
    jsContent.includes("if (currentUser && currentUser.tier === 'super_admin') return;") &&
    jsContent.includes("function showIncomingCallPop(data)"),
    true, true);

  assert('checkScheduledCallbacks suppresses autodial for super_admin',
    jsContent.includes("currentUser.tier === 'super_admin'") &&
    jsContent.includes("function checkScheduledCallbacks()"),
    true, true);

  assert('showScheduledCallbackAutoDialPop suppresses autodial for super_admin',
    jsContent.includes("function showScheduledCallbackAutoDialPop(lead){\n  if (currentUser && currentUser.tier === 'super_admin') return;"),
    true, true);

  assert('showApp suppresses headerDialerBtn and sldsPresencePillWrap for super_admin',
    jsContent.includes("'headerDialerBtn','sldsPresencePillWrap','sldsActiveBreakPill'") &&
    jsContent.includes("el.style.display = (isStateHead || isSuperAdmin) ? 'none' : '';"),
    true, true);

  assert('showApp displays sldsExecRoleBadge for super_admin and hides crmDialerWidget',
    jsContent.includes("execBadge.style.display = isSuperAdmin ? 'inline-flex' : 'none';") &&
    jsContent.includes("if (dialerWidget) dialerWidget.classList.add('hidden');"),
    true, true);

  assert('HTML contains sldsExecRoleBadge and execPipelineRibbon',
    htmlContent.includes('id="sldsExecRoleBadge"') &&
    htmlContent.includes('id="execPipelineRibbon"'),
    true, true);

  assert('JS contains updateExecPipelineRibbon and filterLeadsByStage',
    jsContent.includes('function updateExecPipelineRibbon()') &&
    jsContent.includes('window.filterLeadsByStage = function'),
    true, true);

  // -------------------------------------------------------------------------
  // SECTION 2: Navigation Rail & View Curation for Super Admin
  // -------------------------------------------------------------------------
  console.log('\n--- Section 2: Executive Navigation Rail & View Curation ---');
  assert('SUPER_ADMIN_HIDDEN_VIEWS is defined in app.js',
    jsContent.includes("const SUPER_ADMIN_HIDDEN_VIEWS = ["),
    true, true);

  // Owner, 30 Oct 2026: the Super Admin is the central management screen, so only one person's own work screens stay
  // hidden; every business module (accounts, purchase/spares, marketing, dealers, production, expenses, feedback,
  // reminders, targets & rewards, customers) is reachable. Checked against the actual arrays, not just the file text.
  const hiddenDecl = (jsContent.match(/const SUPER_ADMIN_HIDDEN_VIEWS = \[([^\]]*)\]/) || [])[1] || '';
  const moduleDecl = (jsContent.match(/const SUPER_ADMIN_MODULE_VIEWS = \[([^\]]*)\]/) || [])[1] || '';
  ['dashboard', 'tasks', 'regional', 'statepanel', 'myportal'].forEach(v => {
    assert(`SUPER_ADMIN_HIDDEN_VIEWS includes '${v}' (personal screen)`, hiddenDecl.includes(`'${v}'`), true, true);
  });
  ['customers', 'dealers', 'marketing', 'production', 'spares', 'reminders', 'feedback', 'accounts', 'expenses', 'rewards'].forEach(v => {
    assert(`Super Admin reaches the '${v}' module (not hidden, listed in SUPER_ADMIN_MODULE_VIEWS)`, !hiddenDecl.includes(`'${v}'`) && moduleDecl.includes(`'${v}'`), true, true);
  });

  assert('Super Admin hides navPilotFeedback button',
    jsContent.includes("const pfBtn = document.getElementById('navPilotFeedback');\n    if (pfBtn) pfBtn.style.display = 'none';"),
    true, true);

  assert('Super Admin defaults to admintower if activeNav is suppressed',
    jsContent.includes("SUPER_ADMIN_HIDDEN_VIEWS.includes(activeNav)") &&
    jsContent.includes("data-view=\"admintower\""),
    true, true);

  // -------------------------------------------------------------------------
  // SECTION 3: Preservation of Non-Super Admin Roles (Zero Regression)
  // -------------------------------------------------------------------------
  console.log('\n--- Section 3: Preservation of Non-Super Admin Roles ---');
  assert('Sales Engineer cockpit (#view-dashboard) exists and untouched in HTML',
    htmlContent.includes('id="view-dashboard"') &&
    htmlContent.includes('id="myLeadsCardBody"') &&
    htmlContent.includes('id="myOppsCardBody"'),
    true, true);

  assert('Non-super-admin roles restore dashboard in showApp()',
    jsContent.includes("const dashBtn = document.querySelector(`.nav-item[data-view=\"dashboard\"]`);\n    if (dashBtn && !['service_engineer','production','accounts'].includes(currentUser.tier)) {\n      dashBtn.style.display = '';"),
    true, true);

  // Updated 15 Oct 2026: the routing moved from a one-line ternary to an if/else that shows the
  // Service Engineer rail (which includes myportal) and hides navMyPortal for everyone else.
  // Same behaviour, asserted structurally instead of as an exact old string.
  assert('Service Engineer portal routing remains intact',
    jsContent.includes("const isServiceEngineer = currentUser.tier === 'service_engineer';") &&
    /\['myportal', 'amc', 'spares', 'attendance', 'alerts'[^\]]*\]\.forEach/.test(jsContent) &&
    /\} else \{\s*document\.getElementById\('navMyPortal'\)\.style\.display = 'none';\s*\}/.test(jsContent),
    true, true);

  assert('Production engineering view routing remains intact',
    jsContent.includes("const isProduction = currentUser.tier === 'production';"),
    true, true);

  assert('Accounts finance view routing remains intact',
    jsContent.includes("const isAccounts = currentUser.tier === 'accounts';"),
    true, true);

  // -------------------------------------------------------------------------
  // SECTION 4: Attendance Executive Workforce Monitor
  // -------------------------------------------------------------------------
  console.log('\n--- Section 4: Attendance Executive View Curation ---');
  assert('HTML contains hrmsPunchControlsWrap for field staff punch controls',
    htmlContent.includes('id="hrmsPunchControlsWrap"'),
    true, true);

  assert('HTML contains hrmsExecControlsWrap for executive workforce badge',
    htmlContent.includes('id="hrmsExecControlsWrap"'),
    true, true);

  assert('renderAttendanceWidget toggles punch controls based on super_admin tier',
    jsContent.includes("if (currentUser && currentUser.tier === 'super_admin') {\n    if (punchControlsWrap) punchControlsWrap.style.display = 'none';\n    if (execControlsWrap) execControlsWrap.style.display = 'flex';") &&
    jsContent.includes("if (punchControlsWrap) punchControlsWrap.style.display = 'flex';\n    if (execControlsWrap) execControlsWrap.style.display = 'none';"),
    true, true);

  assert('renderAttendance calculates company-wide totals for super_admin',
    jsContent.includes("const isSuperAdminUser = currentUser && currentUser.tier === 'super_admin';") &&
    jsContent.includes("const targetMonthRows = isSuperAdminUser"),
    true, true);

  assert('renderAttendance updates KPI labels to company workforce metrics for super_admin',
    jsContent.includes("isSuperAdminUser ? 'Total Workforce Man-Days (This Month)' : 'Present Days (This Month)'"),
    true, true);

  assert('HTML contains hrmsPersonalShiftWrap and hrmsExecHeadcountWrap',
    htmlContent.includes('id="hrmsPersonalShiftWrap"') &&
    htmlContent.includes('id="hrmsExecHeadcountWrap"'),
    true, true);

  assert('renderAttendanceWidget toggles personal shift vs executive headcount',
    jsContent.includes("if (personalShiftWrap) personalShiftWrap.style.display = 'none';") &&
    jsContent.includes("if (execHeadcountWrap) execHeadcountWrap.style.display = '';"),
    true, true);

  assert('HTML contains hrmsPersonalTimerWrap and hrmsExecRosterWrap',
    htmlContent.includes('id="hrmsPersonalTimerWrap"') &&
    htmlContent.includes('id="hrmsExecRosterWrap"'),
    true, true);

  assert('renderAttendanceWidget toggles personal stopwatch timer vs executive roster summary',
    jsContent.includes("if (personalTimerWrap) personalTimerWrap.style.display = 'none';") &&
    jsContent.includes("if (execRosterWrap) execRosterWrap.style.display = 'block';"),
    true, true);

  // -------------------------------------------------------------------------
  // SECTION 5: Setup & Administration View (#view-admin) Decluttering
  // -------------------------------------------------------------------------
  console.log('\n--- Section 5: Setup & Admin View (#view-admin) Decluttering ---');
  assert('#view-admin no longer contains duplicate adminCompanyOverview in HTML',
    !htmlContent.includes('id="adminCompanyOverview"'),
    true, !htmlContent.includes('id="adminCompanyOverview"'));

  assert('#view-admin no longer contains duplicate adminOperationalHealth in HTML',
    !htmlContent.includes('id="adminOperationalHealth"'),
    true, !htmlContent.includes('id="adminOperationalHealth"'));

  assert('#view-admin no longer contains duplicate adminOverloadedEmployees in HTML',
    !htmlContent.includes('id="adminOverloadedEmployees"'),
    true, !htmlContent.includes('id="adminOverloadedEmployees"'));

  assert('#view-admin no longer contains duplicate adminCapacityIssues in HTML',
    !htmlContent.includes('id="adminCapacityIssues"'),
    true, !htmlContent.includes('id="adminCapacityIssues"'));

  assert('#view-admin no longer contains temporary adminPilotFeedbackCard in HTML',
    !htmlContent.includes('id="adminPilotFeedbackCard"'),
    true, !htmlContent.includes('id="adminPilotFeedbackCard"'));

  assert('#view-admin retains Communication Gateways & Integrations card',
    htmlContent.includes('id="adminIntegrations"') &&
    htmlContent.includes('Communication Gateways &amp; Integrations'),
    true, true);

  assert('#view-admin retains Lead Response SLA configuration',
    htmlContent.includes('id="leadSlaPresetSelect"') &&
    htmlContent.includes('id="currentLeadSlaBadge"'),
    true, true);

  assert('#view-admin retains Service Complaint SLA & Smart Routing',
    htmlContent.includes('id="serviceComplaintSlaHours"') &&
    htmlContent.includes('id="scAssignmentMethodSelect"'),
    true, true);

  assert('#view-admin retains Territory Branches configuration',
    htmlContent.includes('id="branchesBody"') &&
    htmlContent.includes('id="addBranchBtn"'),
    true, true);

  assert('#view-admin retains Database Backup and CSV Export options',
    htmlContent.includes('id="triggerBackupBtn"') &&
    htmlContent.includes('href="/api/export/leads.csv"'),
    true, true);

  assert('#view-admin backupsList has compact scroll container styling',
    htmlContent.includes('id="backupsList" style="margin-top:12px;max-height:180px;overflow-y:auto;'),
    true, true);

  assert('renderAdmin handles removed overview elements safely with null-checks',
    jsContent.includes("const elCompany = document.getElementById('adminCompanyOverview');\n  if (elCompany)") &&
    jsContent.includes("const elHealth = document.getElementById('adminOperationalHealth');\n  if (elHealth)"),
    true, true);

  assert('#view-admin contains Salesforce Setup Console Quick Find & Sidebar tree',
    htmlContent.includes('id="setupQuickFind"') &&
    htmlContent.includes('class="setup-sidebar"') &&
    htmlContent.includes('class="setup-tree"'),
    true, true);

  assert('#view-admin contains Salesforce Setup breadcrumb bar',
    htmlContent.includes('id="setupActiveBreadcrumb"') &&
    htmlContent.includes('class="setup-header-breadcrumb"'),
    true, true);

  assert('#view-admin contains Salesforce Setup panels (Home, Branches, Lead SLA, Service SLA, Data)',
    htmlContent.includes('id="setup-panel-home"') &&
    htmlContent.includes('id="setup-panel-branches"') &&
    htmlContent.includes('id="setup-panel-leadsla"') &&
    htmlContent.includes('id="setup-panel-servicesla"') &&
    htmlContent.includes('id="setup-panel-data"'),
    true, true);

  assert('JS exports window.switchSetupPanel and window.initSetupQuickFind',
    jsContent.includes('window.switchSetupPanel = function') &&
    jsContent.includes('window.initSetupQuickFind = function'),
    true, true);

  // -------------------------------------------------------------------------
  // SECTION 6: Control Tower (#view-admintower) Integrity
  // -------------------------------------------------------------------------
  console.log('\n--- Section 6: Control Tower (#view-admintower) Integrity ---');
  assert('#view-admintower section exists in HTML',
    htmlContent.includes('id="view-admintower"'),
    true, true);

  const kpis = ['kpiCardPipeline', 'kpiCardSla', 'kpiCardUnassigned', 'kpiCardWorkforce', 'kpiCardOrders6A', 'kpiCardAmc'];
  kpis.forEach(k => {
    assert(`Control Tower KPI card '${k}' exists in HTML`,
      htmlContent.includes(`id="${k}"`),
      true, true);
  });

  const actions = ['towerAssignByStateBtn', 'towerAddUserBtn', 'towerRunAmcSweepBtn', 'towerBackupDbBtn', 'towerAuditTrailBtn'];
  actions.forEach(a => {
    assert(`Control Tower quick action '${a}' exists in HTML`,
      htmlContent.includes(`id="${a}"`),
      true, true);
  });

  const exceptions = ['towerSalesExceptionsBody', 'towerEngExceptionsBody', 'towerServiceExceptionsBody', 'towerWorkforceExceptionsBody'];
  exceptions.forEach(e => {
    assert(`Control Tower exception table '${e}' exists in HTML`,
      htmlContent.includes(`id="${e}"`),
      true, true);
  });

  // -------------------------------------------------------------------------
  // SECTION 7: Executive Commercial Governance & Quotations (#view-quotations)
  // -------------------------------------------------------------------------
  console.log('\n--- Section 7: Executive Commercial Governance & Quotations ---');
  assert('HTML contains execQuoteRibbon with executive commercial cards',
    htmlContent.includes('id="execQuoteRibbon"') &&
    htmlContent.includes('id="eqrTotalCount"') &&
    htmlContent.includes('id="eqrPendingCount"') &&
    htmlContent.includes('id="eqrActiveCount"') &&
    htmlContent.includes('id="eqrWonCount"') &&
    htmlContent.includes('id="eqrExpiredCount"'),
    true, true);

  assert('HTML contains dynamic quoteEyebrow and quoteTitle',
    htmlContent.includes('id="quoteEyebrow"') &&
    htmlContent.includes('id="quoteTitle"'),
    true, true);

  assert('showApp suppresses newQuoteBtn and sldsUtilTodo for super_admin',
    jsContent.includes("'newQuoteBtn'") &&
    jsContent.includes("'sldsUtilTodo'") &&
    jsContent.includes("el.style.display = (isStateHead || isSuperAdmin) ? 'none' : '';"),
    true, true);

  assert('showApp curates quote titles for super_admin',
    jsContent.includes("quoteEyebrow.textContent = 'Sales';") &&
    // 10 Nov 2026: plain wording (owner): 'Quotations & approvals' for the Super Admin, 'Quotations' for others.
    jsContent.includes("quoteTitle.textContent = isSuperAdmin ? 'Quotations & approvals' : 'Quotations';"),
    true, true);

  // P18: these two checks searched app.js for pre-UI-1 code text. The same rules are now checked by
  // behaviour in test/super-admin-quote-list-browser.test.js (Super Admin: no Submit Approval button;
  // status shown as a read-only badge with no dropdown). Kept here as comments:
  // assert('renderQuotes suppresses Submit Approval button for super_admin',
  //   jsContent.includes("(!isSuperAdmin && q.status==='draft' && q.approval_status!=='pending')? `<button class=\"btn btn-ghost btn-sm\" onclick=\"submitQuoteApproval('${q.id}')\">Submit Approval</button>`:''"),
  //   true, true);
  //
  // assert('renderQuotes renders governed read-only status badge for super_admin',
  //   jsContent.includes("(q.status === 'won' || isSuperAdmin)") &&
  //   jsContent.includes("<span class=\"badge ${meta.badge}\">${meta.label}</span>"),
  //   true, true);

  assert('JS contains updateExecQuoteRibbon and window.filterQuotesByStage',
    jsContent.includes('function updateExecQuoteRibbon()') &&
    jsContent.includes('window.filterQuotesByStage = (stage) =>'),
    true, true);

  // -------------------------------------------------------------------------
  // SECTION 8: State-Wise Real-Time Workforce & Telephony Hub (#view-attendance)
  // -------------------------------------------------------------------------
  console.log('\n--- Section 8: State-Wise Real-Time Workforce & Telephony Hub ---');
  assert('HTML contains execWorkforceHub, rosterFilterRibbon, and stateWorkforceAccordion',
    htmlContent.includes('id="execWorkforceHub"') &&
    htmlContent.includes('id="rosterFilterRibbon"') &&
    htmlContent.includes('id="stateWorkforceAccordion"') &&
    htmlContent.includes('id="rosterSearchInput"') &&
    htmlContent.includes('id="rosterToggleAllBtn"'),
    true, true);

  assert('HTML contains status cards for All, On Call, Available, Break, Offline, and Calls Today',
    htmlContent.includes('id="rosterCardTotal"') &&
    htmlContent.includes('id="rosterCardOnCall"') &&
    htmlContent.includes('id="rosterCardAvailable"') &&
    htmlContent.includes('id="rosterCardOnBreak"') &&
    htmlContent.includes('id="rosterCardOffline"') &&
    htmlContent.includes('id="rosterCardCallsCompleted"'),
    true, true);

  const routeContent = fs.readFileSync(path.join(__dirname, '../routes/attendance.js'), 'utf8');
  assert('GET /api/attendance/live-roster route is defined in attendance.js',
    routeContent.includes("router.get('/live-roster'") &&
    routeContent.includes('total_staff') &&
    routeContent.includes('on_call_count') &&
    routeContent.includes('available_count') &&
    routeContent.includes('statesObj'),
    true, true);

  assert('JS exports window.loadLiveWorkforceRoster, renderLiveWorkforceRoster, and filtering functions',
    jsContent.includes('window.loadLiveWorkforceRoster = async function') &&
    jsContent.includes('window.renderLiveWorkforceRoster = function') &&
    jsContent.includes('window.setRosterStatusFilter = function') &&
    jsContent.includes('window.filterLiveRoster = function') &&
    jsContent.includes('window.toggleStateAccordion = function') &&
    jsContent.includes('window.toggleAllStateAccordions = function'),
    true, true);

  // REVISED (individual-contributor roster gating).
  //
  // This assertion used to require the exact literal
  //   "async function renderAttendance(){\n  loadLiveWorkforceRoster();"
  // i.e. it pinned an UNCONDITIONAL roster fetch for every tier. The Workforce tab now
  // hides #execWorkforceHub (the "State-Wise Real-Time Workforce & Telephony Hub") for
  // individual contributors — sales_engineer and service_engineer — because a company-wide
  // roster by state/territory is a manager oversight tool, not part of a personal
  // attendance page. Fetching /attendance/live-roster for those tiers pulled attendance and
  // telephony data for the whole company into the browser purely to never render it.
  //
  // So the requirement has two halves, and both are now asserted:
  //   1. management tiers DO fetch the roster  -> guarded by canViewWorkforceHub()
  //   2. individual contributors do NOT fetch  -> the guard short-circuits before the call
  //
  // A bare `loadLiveWorkforceRoster();` substring check would pass under BOTH an
  // unconditional call and a properly guarded one, so it could not tell the two behaviours
  // apart. The guard is therefore asserted structurally: the call must be the guarded form,
  // and canViewWorkforceHub() must be a tier allow-list that excludes the two individual
  // contributor tiers by construction.
  assert('renderAttendance fetches the live roster only for workforce-hub tiers',
    // (1) the fetch still happens inside renderAttendance(), and the call is the guarded
    //     single-statement form. Matched with a regex rather than a literal so that the
    //     explanatory comment above the guard is allowed to exist and evolve.
    /async function renderAttendance\(\)\{[\s\S]{0,800}?if \(canViewWorkforceHub\(\)\) loadLiveWorkforceRoster\(\);/.test(jsContent) &&
    // ...and the old unconditional form is gone entirely
    !jsContent.includes("async function renderAttendance(){\n  loadLiveWorkforceRoster();") &&
    // (2) the guard is a tier allow-list, not a hardcoded "always true"
    jsContent.includes("const WORKFORCE_HUB_TIERS = [...MANAGEMENT_TIERS, 'sales_director'];") &&
    jsContent.includes("function canViewWorkforceHub(){\n  return !!(currentUser && WORKFORCE_HUB_TIERS.includes(currentUser.tier));\n}") &&
    // MANAGEMENT_TIERS is a management-only list, so sales_engineer / service_engineer
    // cannot appear in WORKFORCE_HUB_TIERS and are therefore excluded from the fetch.
    // (updated 15 Oct 2026: MANAGEMENT_TIERS has since grown to include crm_admin, sales_head,
    // sales_director and service_manager, so the exact literal is no longer pinned; what matters
    // is that it holds no individual-contributor tier.)
    /const MANAGEMENT_TIERS = \[[^\]]*\];/.test(jsContent) &&
    !/const MANAGEMENT_TIERS = \[[^\]]*'(sales_engineer|service_engineer)'[^\]]*\];/.test(jsContent) &&
    // the same helper drives the display gate, so fetch and visibility cannot drift apart
    jsContent.includes("workforceHubEl.style.display = canViewWorkforceHub() ? '' : 'none';"),
    true, true);

  assert('workforce hub tier allow-list excludes sales_engineer and service_engineer',
    // MANAGEMENT_TIERS (and 'sales_director') contain no individual-contributor tier, which
    // is what makes the fetch+display skip correct for sales_engineer and service_engineer.
    /const MANAGEMENT_TIERS = \[[^\]]*\];/.test(jsContent) &&
    !/const MANAGEMENT_TIERS = \[[^\]]*'sales_engineer'[^\]]*\];/.test(jsContent) &&
    !/const MANAGEMENT_TIERS = \[[^\]]*'service_engineer'[^\]]*\];/.test(jsContent),
    true, true);

  // -------------------------------------------------------------------------
  // SECTION 9: Role-Curated App Launcher Modal & Rail Zero-Leakage
  // -------------------------------------------------------------------------
  console.log('\n--- Section 9: Role-Curated App Launcher & Rail Zero-Leakage ---');
  assert('HTML contains dynamic appLauncherGrid and appLauncherSearch',
    htmlContent.includes('id="appLauncherGrid"') &&
    htmlContent.includes('id="appLauncherSearch"'),
    true, true);

  assert('No orphaned Users tags in left rail markup',
    !htmlContent.includes('<span class="slds-rail-label">Users</span></button>'),
    true, true);

  // Owner, 30 Oct 2026: the Super Admin now sees Production and Expenses; the rules for every other role are unchanged.
  assert('showApp shows navProduction and navExpenses to the Super Admin, other roles as before',
    jsContent.includes("document.getElementById('navProduction').style.display = (isSuperAdmin || isProduction || MANAGEMENT_TIERS.includes(currentUser.tier)) ? '' : 'none';") &&
    jsContent.includes("if(navExpenses) navExpenses.style.display = (isSuperAdmin || (!isProduction && currentUser.tier !== 'support')) ? '' : 'none';"),
    true, true);

  assert('showApp re-asserts SUPER_ADMIN_HIDDEN_VIEWS right before renumberNav',
    jsContent.includes("// Final safeguard: Re-assert suppression of tactical/IC views for Super Admin\n  if (isSuperAdmin) {\n    SUPER_ADMIN_HIDDEN_VIEWS.forEach(view => {") &&
    jsContent.includes("renumberNav();"),
    true, true);

  assert('JS exports window.renderAppLauncherGrid, window.filterAppLauncherGrid, and window.launchAppView',
    jsContent.includes('window.renderAppLauncherGrid = function') &&
    jsContent.includes('window.filterAppLauncherGrid = function') &&
    jsContent.includes('window.launchAppView = function'),
    true, true);

  assert('App Launcher includes 11 Executive apps for Super Admin including admintower, attendance, users',
    jsContent.includes("id: 'admintower', title: 'Control Tower'") &&
    jsContent.includes("id: 'attendance', title: 'Workforce Operations'") &&
    jsContent.includes("id: 'users', title: 'User Access & IAM'") &&
    jsContent.includes("id: 'admin', title: 'System Governance'") &&
    jsContent.includes("id: 'reports', title: 'Executive Analytics'"),
    true, true);

  assert('App Launcher preserves roles for sales_engineer, service_engineer, production, accounts',
    jsContent.includes("else if (role === 'sales_engineer')") &&
    jsContent.includes("else if (role === 'service_engineer')") &&
    jsContent.includes("else if (role === 'production')") &&
    jsContent.includes("else if (role === 'accounts')"),
    true, true);

  assert('closeModal safely closes modals with inline display styles',
    jsContent.includes("if(el.style.display && el.style.display !== 'none') el.style.display = 'none';"),
    true, true);

  console.log('\n-----------------------------------------------------------');
  console.log(`TOTAL CHECKS: ${totalTests} | PASSED: ${passedTests} | FAILED: ${totalTests - passedTests}`);
  console.log('-----------------------------------------------------------');

  process.exit(totalTests === passedTests ? 0 : 1);
}

run();

