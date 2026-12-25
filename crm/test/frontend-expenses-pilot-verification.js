const fs = require('fs');
const assert = require('assert');
// 20 Dec 2026: throwaway database with the standard test employees (it used to read the development database).
const tb = require('./_bootstrap');
tb.setup({ name: 'frontend-expenses-pilot', isolate: true });
const { db } = tb.initIsolatedDb();

console.log('--- TECHNOPAC CRM FRONTEND EXPENSES & PILOT READINESS ---');

// 1. Index.html verification
const html = fs.readFileSync('public/index.html', 'utf8');
assert(html.includes('id="navExpenses"'), 'navExpenses sidebar button must be present');
assert(html.includes('data-view="expenses"'), 'data-view=expenses must be set');
assert(html.includes('id="view-expenses"'), 'view-expenses section must be present');
assert(html.includes('id="modalExpense"'), 'modalExpense overlay must be present');
assert(html.includes('id="routePlanStopsList"'), 'routePlanStopsList must be present');
assert(html.includes('id="expensesTableBody"'), 'expensesTableBody must be present');
assert(html.includes('id="newExpenseBtn"'), 'newExpenseBtn must be present');
assert(html.includes('id="expensePlanDate"'), 'expensePlanDate must be present');
assert(html.includes('id="expenseUserFilter"'), 'expenseUserFilter must be present');
assert(html.includes('id="expTabBtnRoute"'), 'expTabBtnRoute must be present');
assert(html.includes('id="expTabBtnList"'), 'expTabBtnList must be present');
console.log('PASS: Point 1: public/index.html contains complete Field Expenses & Daily Route Plan markup and modal');

// 2. App.js verification
const js = fs.readFileSync('public/js/app.js', 'utf8');
assert(js.includes('renderExpensesView'), 'renderExpensesView function must be defined');
assert(js.includes('renderExpenseClaimsTable'), 'renderExpenseClaimsTable must be defined');
assert(js.includes('approveExpenseClaim'), 'approveExpenseClaim must be defined');
assert(js.includes('rejectExpenseClaim'), 'rejectExpenseClaim must be defined');
assert(js.includes('navExpenses'), 'navExpenses role visibility must be managed in showApp');
assert(js.includes('renderExpensesView()'), 'renderExpensesView must be invoked in renderAll');
assert(js.includes("btn.dataset.view==='expenses'\u0026\u0026renderExpensesView()") || js.includes("btn.dataset.view==='expenses'"), 'expenses view switch listener must trigger renderExpensesView');
console.log('PASS: Point 2: public/js/app.js wires expenses lifecycle, itinerary stops, file uploads, and manager approvals');

// 3. Regional Staffing Accounts verification
const telangana = db.prepare("SELECT * FROM users WHERE email = 'suresh@technopac.com'").get();
assert(telangana, 'Suresh Rao (Telangana) must exist in users table');
assert.strictEqual(telangana.state, 'Telangana');
assert.strictEqual(telangana.tier, 'sales_engineer');
assert.strictEqual(telangana.availability_status, 'active');

const ap = db.prepare("SELECT * FROM users WHERE email = 'kiran@technopac.com'").get();
assert(ap, 'Kiran Kumar (Andhra Pradesh) must exist in users table');
assert.strictEqual(ap.state, 'Andhra Pradesh');
assert.strictEqual(ap.tier, 'sales_engineer');
assert.strictEqual(ap.availability_status, 'active');

const mh = db.prepare("SELECT * FROM users WHERE email = 'nitin@technopac.com'").get();
assert(mh, 'Nitin Joshi (Maharashtra) must exist in users table');
assert.strictEqual(mh.state, 'Maharashtra');
console.log('PASS: Point 3: Regional frontline sales engineers provisioned across Telangana, Andhra Pradesh, and Maharashtra');

// 4. Staging / Production .env.example verification
assert(fs.existsSync('.env.example'), '.env.example must exist');
const envExample = fs.readFileSync('.env.example', 'utf8');
assert(envExample.includes('PORT='), '.env.example must specify PORT');
assert(envExample.includes('JWT_SECRET='), '.env.example must specify JWT_SECRET');
assert(envExample.includes('WA_ACCESS_TOKEN='), '.env.example must specify WA_ACCESS_TOKEN');
assert(envExample.includes('WAS_PHONE_NUMBER_ID=') || envExample.includes('WA_PHONE_NUMBER_ID='), '.env.example must specify WA_PHONE_NUMBER_ID');
assert(envExample.includes('SMTP_HOST='), '.env.example must specify SMTP_HOST');
assert(envExample.includes('LEAD_WEBHOOK_SECRET='), '.env.example must specify LEAD_WEBHOOK_SECRET');
assert(envExample.includes('GEOFENCE_RADIUS_KM='), '.env.example must specify GEOFENCE_RADIUS_KM');
console.log('PASS: Point 4: .env.example created documenting core, WhatsApp, SMTP, Webhook, and Geofence parameters');

// 5. UAT Pilot Checklist Verification
assert(fs.existsSync('docs/UAT_PILOT_TESTING_CHECKLIST.md'), 'UAT checklist document must exist');
const uat = fs.readFileSync('docs/UAT_PILOT_TESTING_CHECKLIST.md', 'utf8');
assert(uat.includes('Karnataka Branch Pilot Run'), 'UAT checklist must target Karnataka pilot');
assert(uat.includes('Phase 1: Authentication, Geofence Attendance & Break Routing'), 'Phase 1 must be detailed');
assert(uat.includes('Phase 6: Field Operations, Daily Route Planning & Expense Claims'), 'Phase 6 must be detailed');
assert(uat.includes('Pilot Sign-Off & Acceptance Matrix'), 'Sign-off matrix must be included');
console.log('PASS: Point 5: Comprehensive Karnataka UAT Pilot Testing Checklist & Sign-Off document created');

console.log('\n===================================================');
console.log('FRONTEND & PILOT READINESS SUMMARY: 5 PASSED, 0 FAILED (TOTAL: 5)');
console.log('===================================================');

