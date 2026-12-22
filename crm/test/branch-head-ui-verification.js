/**
 * Technopac CRM - Branch Head Panel UI & Operational Workspace Verification Suite
 */

const fs = require('fs');
const path = require('path');
const http = require('http');

const tb = require('./_bootstrap');
tb.setup({ name: 'branch-head-ui', isolate: true });

console.log('=== STARTING BRANCH HEAD UI & OPERATIONAL WORKSPACE VERIFICATION ===\n');

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`PASS: ${message}`);
    passed++;
  } else {
    console.error(`FAIL: ${message}`);
    failed++;
  }
}

// -----------------------------------------------------------------------------
// 1. CSS Verification in public/css/style.css
// -----------------------------------------------------------------------------
console.log('--- 1. CSS Verification (Branch Head Styling & Components) ---');
const cssPath = path.join(__dirname, '..', 'public', 'css', 'style.css');
const cssContent = fs.readFileSync(cssPath, 'utf8');

assert(cssContent.includes('.bh-filter-bar'), 'CSS defines .bh-filter-bar toolbar');
assert(cssContent.includes('.bh-reassign-card'), 'CSS defines .bh-reassign-card layout');
assert(cssContent.includes('.bh-reassign-card.best-match'), 'CSS defines .bh-reassign-card.best-match styling');
assert(cssContent.includes('.bh-reassign-tag'), 'CSS defines .bh-reassign-tag');
assert(cssContent.includes('.bh-reassign-tag.match'), 'CSS defines .bh-reassign-tag.match');
assert(cssContent.includes('.bh-reassign-tag.best'), 'CSS defines .bh-reassign-tag.best recommended tag');
assert(cssContent.includes('.bh-reptabs'), 'CSS defines .bh-reptabs subnav bar');
assert(cssContent.includes('.bh-reptab-btn'), 'CSS defines .bh-reptab-btn button');
assert(cssContent.includes('.bh-reptab-btn.active'), 'CSS defines .bh-reptab-btn.active highlight');

// -----------------------------------------------------------------------------
// 2. HTML Structure Verification in public/index.html
// -----------------------------------------------------------------------------
console.log('\n--- 2. HTML Structure Verification (Tabs, Modals, Workspaces) ---');
const htmlPath = path.join(__dirname, '..', 'public', 'index.html');
const htmlContent = fs.readFileSync(htmlPath, 'utf8');

// A. 12 Branch Management Tabs in Subnav
const expectedTabs = [
  'overview', 'enquiries', 'pipeline', 'quotations', 'orders',
  'service', 'amc', 'workforce', 'followups', 'notify', 'reports', 'rewards'
];
for (const tab of expectedTabs) {
  assert(htmlContent.includes(`id="bhTab-${tab}"`), `Subnav contains tab button #bhTab-${tab}`);
  assert(htmlContent.includes(`id="bhPanel-${tab}"`), `Panel container #bhPanel-${tab} exists`);
}

// B. Rich Reassignment Modal
assert(htmlContent.includes('id="modalBranchReassign"'), 'Markup contains #modalBranchReassign modal');
assert(htmlContent.includes('id="bhReassignTitle"'), 'Modal contains #bhReassignTitle');
assert(htmlContent.includes('id="bhReassignSubtitle"'), 'Modal contains #bhReassignSubtitle');
assert(htmlContent.includes('id="bhReassignSearch"'), 'Modal contains search input #bhReassignSearch');
assert(htmlContent.includes('id="bhReassignCandidateCount"'), 'Modal contains count pill #bhReassignCandidateCount');
assert(htmlContent.includes('id="bhReassignCandidatesList"'), 'Modal contains list host #bhReassignCandidatesList');
assert(htmlContent.includes('id="bhReassignLoading"'), 'Modal contains loading indicator #bhReassignLoading');
assert(htmlContent.includes('id="bhReassignEmpty"'), 'Modal contains empty state #bhReassignEmpty');

// C. Operational Toolbars & Pagination in Branch Panels
assert(htmlContent.includes('id="spUnassignedSearch"'), 'Enquiries contains #spUnassignedSearch');
assert(htmlContent.includes('id="spUnassignedSourceFilter"'), 'Enquiries contains #spUnassignedSourceFilter');
assert(htmlContent.includes('id="spUnassignedPagination"'), 'Enquiries contains #spUnassignedPagination');

assert(htmlContent.includes('id="spApprovalsSearch"'), 'Quotations contains #spApprovalsSearch');
assert(htmlContent.includes('id="spApprovalsPagination"'), 'Quotations contains #spApprovalsPagination');
assert(htmlContent.includes('id="spRespSearch"'), 'Quotations contains #spRespSearch');
assert(htmlContent.includes('id="spRespChannelFilter"'), 'Quotations contains #spRespChannelFilter');
assert(htmlContent.includes('id="spResponsePagination"'), 'Quotations contains #spResponsePagination');

assert(htmlContent.includes('id="spOrdersSearch"'), 'Orders contains #spOrdersSearch');
assert(htmlContent.includes('id="spOrdersStageFilter"'), 'Orders contains #spOrdersStageFilter');
assert(htmlContent.includes('id="spOrdersDelayFilter"'), 'Orders contains #spOrdersDelayFilter');
assert(htmlContent.includes('id="spOrdersPagination"'), 'Orders contains #spOrdersPagination');
assert(htmlContent.includes('id="spTechSearch"'), 'Orders contains #spTechSearch');
assert(htmlContent.includes('id="spTechApprovalPagination"'), 'Orders contains #spTechApprovalPagination');

assert(htmlContent.includes('id="spServiceSearch"'), 'Service contains #spServiceSearch');
assert(htmlContent.includes('id="spServiceStatusFilter"'), 'Service contains #spServiceStatusFilter');
assert(htmlContent.includes('id="spServicePriorityFilter"'), 'Service contains #spServicePriorityFilter');
assert(htmlContent.includes('id="spServiceSlaFilter"'), 'Service contains #spServiceSlaFilter');
assert(htmlContent.includes('id="spServicePagination"'), 'Service contains #spServicePagination');
assert(htmlContent.includes('id="spEscalationPagination"'), 'Service contains #spEscalationPagination');

assert(htmlContent.includes('id="spAmcSearch"'), 'AMC contains #spAmcSearch');
assert(htmlContent.includes('id="spAmcStatusFilter"'), 'AMC contains #spAmcStatusFilter');
assert(htmlContent.includes('id="spAmcPagination"'), 'AMC contains #spAmcPagination');

assert(htmlContent.includes('id="spAttendanceSearch"'), 'Workforce contains #spAttendanceSearch');
assert(htmlContent.includes('id="spAttendanceStatusFilter"'), 'Workforce contains #spAttendanceStatusFilter');
assert(htmlContent.includes('id="spAttendancePagination"'), 'Workforce contains #spAttendancePagination');
assert(htmlContent.includes('id="spWorkloadSearch"'), 'Workforce contains #spWorkloadSearch');
assert(htmlContent.includes('id="spWorkloadPagination"'), 'Workforce contains #spWorkloadPagination');

assert(htmlContent.includes('id="spActivitySearch"'), 'Follow-ups contains #spActivitySearch');
assert(htmlContent.includes('id="spActivityPagination"'), 'Follow-ups contains #spActivityPagination');
assert(htmlContent.includes('id="spPreSalesSearch"'), 'Follow-ups contains #spPreSalesSearch');
assert(htmlContent.includes('id="spPreSalesPagination"'), 'Follow-ups contains #spPreSalesPagination');

// D. Notifications Workspace
assert(htmlContent.includes('id="spNotifyCard"'), 'Notifications panel contains #spNotifyCard');
assert(htmlContent.includes('id="spNotifyMarkAllReadBtn"'), 'Notifications panel contains Mark All Read button');
assert(htmlContent.includes('id="spNtTotal"'), 'Notifications panel contains #spNtTotal metric');
assert(htmlContent.includes('id="spNtUnread"'), 'Notifications panel contains #spNtUnread metric');
assert(htmlContent.includes('id="spNtCritical"'), 'Notifications panel contains #spNtCritical metric');
assert(htmlContent.includes('id="spNtSla"'), 'Notifications panel contains #spNtSla metric');
assert(htmlContent.includes('id="spNotifyCategoryChips"'), 'Notifications panel contains category filter chips');
assert(htmlContent.includes('id="spNotifySearchInput"'), 'Notifications panel contains search input');
assert(htmlContent.includes('id="spNotifyTable"'), 'Notifications panel contains table #spNotifyTable');
assert(htmlContent.includes('id="spNotifyPagination"'), 'Notifications panel contains #spNotifyPagination');

// E. Reports Workspace
assert(htmlContent.includes('id="bhReportTabs"'), 'Reports panel contains subnav #bhReportTabs');
assert(htmlContent.includes('id="bhReportExportBtn"'), 'Reports panel contains CSV export button');
assert(htmlContent.includes('id="bhReportKpis"'), 'Reports panel contains KPI cards host #bhReportKpis');
assert(htmlContent.includes('id="bhReportTableWrap"'), 'Reports panel contains table wrap #bhReportTableWrap');
assert(htmlContent.includes('id="bhReportPagination"'), 'Reports panel contains pagination #bhReportPagination');
assert(htmlContent.includes('id="spPilotFeedbackCard"'), 'State panel retains #spPilotFeedbackCard');

// -----------------------------------------------------------------------------
// 3. JavaScript Logic Verification in public/js/app.js
// -----------------------------------------------------------------------------
console.log('\n--- 3. JavaScript Logic Verification (Handlers & Helpers) ---');
const jsPath = path.join(__dirname, '..', 'public', 'js', 'app.js');
const jsContent = fs.readFileSync(jsPath, 'utf8');

const expectedHandlers = [
  'openBranchReassignModal',
  'renderBranchReassignCandidates',
  'filterBranchReassignCandidates',
  'executeBranchReassign',
  'openServiceReassign',
  'filterUnassignedLeadsTable',
  'filterBranchApprovalsTable',
  'filterBranchResponseTable',
  'filterBranchOrdersTable',
  'filterBranchTechTable',
  'filterBranchServiceTable',
  'renderBranchEscalationsTable',
  'filterBranchAmcTable',
  'filterBranchAttendanceTable',
  'filterBranchWorkloadTable',
  'filterBranchActivityTable',
  'filterBranchPreSalesTable',
  'renderBranchNotifications',
  'setBranchNotifyCategory',
  'filterBranchNotificationsTable',
  'markBranchNotificationRead',
  'markAllBranchNotificationsRead',
  'renderBranchReports',
  'switchBranchReportTab',
  'loadBranchReport',
  'exportCurrentBranchReport'
];

for (const fn of expectedHandlers) {
  assert(jsContent.includes(fn), `app.js defines ${fn}`);
}

// -----------------------------------------------------------------------------
// 4. Live Server HTTP Verification
// -----------------------------------------------------------------------------
console.log('\n--- 4. Live Server HTTP Static Serving Verification ---');

(async () => {
  let server = null;
  try {
    server = await tb.startTestServer();
    const baseUrl = server.baseUrl;
    const fetch = global.fetch || require('node-fetch');

    const htmlRes = await fetch(`${baseUrl}/`);
    assert(htmlRes.status === 200, `GET / returned 200 (got: ${htmlRes.status})`);
    const htmlBody = await htmlRes.text();
    assert(htmlBody.includes('id="modalBranchReassign"'), 'HTTP served index.html contains modalBranchReassign');
    assert(htmlBody.includes('id="bhPanel-notify"'), 'HTTP served index.html contains bhPanel-notify');
    assert(htmlBody.includes('id="bhReportTabs"'), 'HTTP served index.html contains bhReportTabs');

    const cssRes = await fetch(`${baseUrl}/css/style.css`);
    assert(cssRes.status === 200, `GET /css/style.css returned 200 (got: ${cssRes.status})`);
    const cssBody = await cssRes.text();
    assert(cssBody.includes('.bh-reassign-card'), 'HTTP served style.css contains .bh-reassign-card');
    assert(cssBody.includes('.bh-reptabs'), 'HTTP served style.css contains .bh-reptabs');

    const jsRes = await fetch(`${baseUrl}/js/app.js`);
    assert(jsRes.status === 200, `GET /js/app.js returned 200 (got: ${jsRes.status})`);
    const jsBody = await jsRes.text();
    assert(jsBody.includes('openBranchReassignModal'), 'HTTP served app.js contains openBranchReassignModal');
    assert(jsBody.includes('renderBranchNotifications'), 'HTTP served app.js contains renderBranchNotifications');
    assert(jsBody.includes('exportCurrentBranchReport'), 'HTTP served app.js contains exportCurrentBranchReport');
  } catch (err) {
    console.error('Test suite error:', err);
    failed++;
  } finally {
    if (server) await server.stop();
    console.log(`\n==================================================`);
    console.log(`BRANCH HEAD UI VERIFICATION: ${passed} PASSED, ${failed} FAILED (TOTAL: ${passed + failed})`);
    console.log(`==================================================\n`);
    process.exitCode = failed > 0 ? 1 : 0;
  }
})();
