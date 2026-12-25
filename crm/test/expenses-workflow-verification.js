const path = require('path');
const fs = require('fs');
const http = require('http');
const os = require('os');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');

// Shared verification bootstrap (P0 pattern): pins the JWT key and gives this run its own
// isolated root under %TEMP% (DB, backups, marker, artifacts) before any app module loads.
const tb = require('./_bootstrap');
tb.setup({ name: 'expenses-workflow-verification', isolate: true });

const testDbPath = process.env.TEST_DB_PATH;
process.env.PORT = '0';

const db = require('../db');
require('../routes/sales-workflow'); // creates the advance and bank-detail tables at load, as server.js does
const expensesRouter = require('../routes/expenses');
const { SECRET } = require('../middleware/auth');

const app = express();
app.use(express.json());
app.use(cookieParser());
app.use('/api/expenses', expensesRouter);

let server;
let baseUrl;

function authCookie(user) {
  const token = jwt.sign(
    { id: user.id, name: user.name, role: user.role, tier: user.tier, access_scope: user.access_scope, state: user.state, branch: user.branch },
    SECRET,
    { expiresIn: '1h' }
  );
  return `tp_token=${token}`;
}

async function request(method, pathUrl, body = null, user = null) {
  const url = new URL(pathUrl, baseUrl);
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (user) headers['Cookie'] = authCookie(user);

  const res = await fetch(url.href, {
    method,
    headers,
    body: body ? JSON.stringify(body) : null,
  });

  let resBody = null;
  const text = await res.text();
  try { resBody = JSON.parse(text); } catch (e) { resBody = text; }
  return { status: res.status, body: resBody };
}

let passed = 0;
let failed = 0;

function assert(description, condition, expected, actual) {
  if (condition) {
    passed++;
    console.log(`PASS: ${description}`);
  } else {
    failed++;
    console.error(`FAIL: ${description} | Expected: ${expected} | Actual: ${JSON.stringify(actual)}`);
  }
}

async function runTests() {
  // The real server accepts requests only after its start-up migrations; do the same here.
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  await new Promise((resolve) => {
    server = http.createServer(app);
    server.listen(0, () => {
      const port = server.address().port;
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });

  console.log('--- TECHNOPAC CRM FIELD EXPENSES & ROUTE PLAN VERIFICATION ---');

  // Create test users: Admin, Karnataka State Head, Karnataka Sales Rep, Tamil Nadu Sales Rep
  const admin = { id: 1, name: 'Admin', role: 'admin', tier: 'super_admin', access_scope: 'all_india', state: 'Karnataka', branch: 'Bangalore' };
  db.prepare(`INSERT OR REPLACE INTO users (id, name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at)
    VALUES (1, 'Admin', 'admin_exp@example.com', 'x', 'admin', 'super_admin', 'all_india', 'Karnataka', 'Bangalore', 1, 0, ?)`).run(Date.now());

  const stateHeadKA = { id: 2, name: 'KA Head', role: 'staff', tier: 'state_head', access_scope: 'state_wise', state: 'Karnataka', branch: 'Bangalore' };
  db.prepare(`INSERT OR REPLACE INTO users (id, name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at)
    VALUES (2, 'KA Head', 'kahead@example.com', 'x', 'staff', 'state_head', 'state_wise', 'Karnataka', 'Bangalore', 1, 0, ?)`).run(Date.now());

  const salesRepKA = { id: 3, name: 'Rajesh KA', role: 'staff', tier: 'sales_engineer', access_scope: 'self_leads_only', state: 'Karnataka', branch: 'Bangalore' };
  db.prepare(`INSERT OR REPLACE INTO users (id, name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at)
    VALUES (3, 'Rajesh KA', 'rajesh_exp@example.com', 'x', 'staff', 'sales_engineer', 'self_leads_only', 'Karnataka', 'Bangalore', 1, 0, ?)`).run(Date.now());

  const salesRepTN = { id: 4, name: 'Priya TN', role: 'staff', tier: 'sales_engineer', access_scope: 'self_leads_only', state: 'Tamil Nadu', branch: 'Chennai' };
  db.prepare(`INSERT OR REPLACE INTO users (id, name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at)
    VALUES (4, 'Priya TN', 'priya_exp@example.com', 'x', 'staff', 'sales_engineer', 'self_leads_only', 'Tamil Nadu', 'Chennai', 1, 0, ?)`).run(Date.now());

  // Create a lead in Karnataka
  db.prepare(`INSERT OR REPLACE INTO leads (id, name, phone, email, state, city, branch, status, owner_id, created_at)
    VALUES ('ENQ-0100', 'Mysore Packaging Ltd', '9888800001', 'mysore@pack.com', 'Karnataka', 'Mysore', 'Bangalore', 'assigned', 3, ?)`).run(Date.now());

  // Test 1: Submit valid expense by Rajesh
  const expPayload = {
    visit_date: '2026-09-07',
    category: 'Fuel',
    amount: 1450.50,
    notes: 'Client on-site machine demonstration and requirement gathering',
    lead_id: 'ENQ-0100',
    route_start: 'Bangalore Office',
    route_destination: 'Mysore Industrial Estate',
    distance_km: 145,
  };
  const submitRes = await request('POST', '/api/expenses', expPayload, salesRepKA);
  assert(
    'Point 1: Sales rep submits a field visit expense with amount, route and lead link',
    submitRes.status === 201 && submitRes.body.category === 'Fuel' && submitRes.body.amount === 1450.50,
    '201 Created with Fuel and amount 1450.50',
    submitRes.body
  );
  const expenseId = submitRes.body.id;

  // Test 2: Invalid amount validation
  const badAmountRes = await request('POST', '/api/expenses', { category: 'Fuel', amount: -50 }, salesRepKA);
  assert(
    'Point 2: Negative or zero amount is rejected with 400',
    badAmountRes.status === 400,
    400,
    badAmountRes.status
  );

  // Test 3: Priya in TN submits her own expense
  const tnExp = await request('POST', '/api/expenses', {
    visit_date: '2026-09-07',
    category: 'Travel',
    amount: 500,
    notes: 'Local train to Ambattur',
  }, salesRepTN);
  assert(
    'Point 3: Priya (TN) submits her own expense successfully',
    tnExp.status === 201,
    201,
    tnExp.status
  );

  // Test 4: Scoping - Rajesh (sales rep) sees only his own expenses
  const repListRes = await request('GET', '/api/expenses', null, salesRepKA);
  assert(
    'Point 4: Sales rep can only see their own expenses (self_leads_only)',
    repListRes.status === 200 && repListRes.body.length === 1 && repListRes.body[0].id === expenseId,
    `1 expense (${expenseId})`,
    repListRes.body.map(e => e.id)
  );

  // Test 5: Scoping - Karnataka State Head sees KA expenses (Rajesh), but NOT Priya's (TN)
  const kaHeadListRes = await request('GET', '/api/expenses', null, stateHeadKA);
  assert(
    'Point 5: State Head sees all expenses within their state territory, excludes other states',
    kaHeadListRes.status === 200 && kaHeadListRes.body.length === 1 && kaHeadListRes.body[0].id === expenseId,
    `1 expense (${expenseId})`,
    kaHeadListRes.body.map(e => e.id)
  );

  // Test 6: Scoping - Super Admin sees all expenses (All India)
  const adminListRes = await request('GET', '/api/expenses', null, admin);
  assert(
    'Point 6: Super Admin sees all expenses nationwide across all states',
    adminListRes.status === 200 && adminListRes.body.length === 2,
    '2 expenses',
    adminListRes.body.length
  );

  // Test 7: Unauthorized approval - sales rep cannot approve their own expense
  const repApproveRes = await request('PATCH', `/api/expenses/${expenseId}/approve`, { notes: 'Self approve' }, salesRepKA);
  assert(
    'Point 7: Individual contributor cannot approve expenses (403 Forbidden)',
    repApproveRes.status === 403,
    403,
    repApproveRes.status
  );

  // Test 8: Manager approval by Karnataka State Head
  const managerApproveRes = await request('PATCH', `/api/expenses/${expenseId}/approve`, { notes: 'Verified route and mileage' }, stateHeadKA);
  assert(
    'Point 8: State Head successfully approves Karnataka field visit expense',
    managerApproveRes.status === 200 && managerApproveRes.body.status === 'approved' && managerApproveRes.body.approved_by_name === 'KA Head',
    'status: approved with approved_by_name: KA Head',
    managerApproveRes.body
  );

  // Test 9: Territory security - KA State Head cannot approve TN expense
  const tnExpId = tnExp.body.id;
  const crossStateApproveRes = await request('PATCH', `/api/expenses/${tnExpId}/approve`, {}, stateHeadKA);
  assert(
    'Point 9: State Head is blocked from approving expenses from other states (403 Forbidden)',
    crossStateApproveRes.status === 403,
    403,
    crossStateApproveRes.status
  );

  // Test 10: Route Plan endpoint
  // Add a service visit and a task for Rajesh on 2026-09-07
  db.prepare(`INSERT OR REPLACE INTO tasks (id, lead_id, type, owner_id, due_date, notes, status, created_at)
    VALUES ('TSK-0099', 'ENQ-0100', 'Field Visit', 3, '2026-09-07', 'Inspect machine installation area', 'open', ?)`).run(Date.now());

  const routePlanRes = await request('GET', '/api/expenses/route-plan?date=2026-09-07', null, salesRepKA);
  assert(
    'Point 10: Route plan returns scheduled itinerary stops, customer details, and linked expenses',
    routePlanRes.status === 200 && routePlanRes.body.stops.length >= 1 && routePlanRes.body.expenses.length === 1 && routePlanRes.body.total_expense_amount === 1450.50,
    'Stops >= 1, expenses = 1, total_expense_amount = 1450.50',
    routePlanRes.body
  );

  // Cleanup
  server.close();
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (e) {}
  // The isolated root (including the database file at testDbPath) is removed by the bootstrap.

  console.log(`\n==================================================`);
  console.log(`EXPENSES VERIFICATION SUMMARY: ${passed} PASSED, ${failed} FAILED (TOTAL: ${passed + failed})`);
  console.log(`==================================================`);

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Test execution error:', err);
  if (server) server.close();
  process.exit(1);
});

