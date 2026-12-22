'use strict';

const cookieParser = require('cookie-parser');
const express = require('express');
const http = require('node:http');
const jwt = require('jsonwebtoken');
const tb = require('./_bootstrap');

tb.setup({ name: 'expenses-monthly-summary', isolate: true });
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const expenses = require('../routes/expenses');

let server;
let baseUrl;
let passed = 0;
let failed = 0;

function check(name, condition, detail = '') {
  if (condition) {
    passed++;
    console.log(`PASS: ${name}`);
  } else {
    failed++;
    console.error(`FAIL: ${name}${detail ? ` - ${detail}` : ''}`);
  }
}

function authCookie(userId) {
  const user = db.prepare(`
    SELECT id, name, email, role, tier, access_scope, state, branch, branch_id
    FROM users WHERE id = ?
  `).get(userId);
  return `tp_token=${jwt.sign(user, SECRET, { expiresIn: '1h' })}`;
}

function insertExpense(id, userId, visitDate, category, amount, status) {
  db.prepare(`
    INSERT INTO field_expenses (id, user_id, visit_date, category, amount, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, userId, visitDate, category, amount, status, Date.now());
}

async function getSummary(userId, search = '') {
  const response = await fetch(`${baseUrl}/api/expenses/monthly-summary${search}`, {
    headers: { Cookie: authCookie(userId) },
  });
  return { status: response.status, body: await response.json() };
}

async function getExpenseList(userId, search = '') {
  const response = await fetch(`${baseUrl}/api/expenses${search}`, {
    headers: { Cookie: authCookie(userId) },
  });
  return { status: response.status, body: await response.json() };
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit',
  }).formatToParts(new Date());
  const year = Number(parts.find((part) => part.type === 'year').value);
  const monthNumber = Number(parts.find((part) => part.type === 'month').value);
  const month = `${year}-${String(monthNumber).padStart(2, '0')}`;
  const previousDate = new Date(Date.UTC(year, monthNumber - 2, 5));
  const previousMonth = `${previousDate.getUTCFullYear()}-${String(previousDate.getUTCMonth() + 1).padStart(2, '0')}`;
  const date = `${month}-05`;

  insertExpense('EXP-SUMMARY-KA-1', users.seKA, date, 'Fuel', 120, 'approved');
  insertExpense('EXP-SUMMARY-KA-2', users.seKA, date, 'Travel', 55, 'pending');
  insertExpense('EXP-SUMMARY-KA-3', users.seKA, date, 'Fuel', 25, 'rejected');
  insertExpense('EXP-SUMMARY-TN-1', users.seTN, date, 'Lodging', 900, 'approved');
  insertExpense('EXP-SUMMARY-KA-OLD', users.seKA, `${previousMonth}-05`, 'Fuel', 700, 'approved');

  const app = express();
  app.use(cookieParser());
  app.use('/api/expenses', expenses);
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  tb.onCleanup(() => new Promise((resolve) => server.close(resolve)));

  const own = await getSummary(users.seKA, `?month=${month}`);
  check('summary includes all own claim statuses for the selected month',
    own.status === 200 && own.body.total_claims === 3 && own.body.total_amount === 200
      && own.body.approved_claims === 1 && own.body.approved_amount === 120
      && own.body.pending_claims === 1 && own.body.pending_amount === 55
      && own.body.rejected_claims === 1 && own.body.rejected_amount === 25,
    `HTTP ${own.status}; ${JSON.stringify(own.body)}`);
  check('summary groups claims by category',
    own.body.by_category?.some((row) => row.category === 'Fuel' && row.claim_count === 2 && row.amount === 145)
      && own.body.by_category?.some((row) => row.category === 'Travel' && row.claim_count === 1 && row.amount === 55),
    JSON.stringify(own.body.by_category));

  const ownList = await getExpenseList(users.seKA, `?from_date=${month}-01&to_date=${month}-31`);
  check('summary uses the same individual-contributor scope as the expense list',
    ownList.status === 200 && ownList.body.length === 3 && own.body.total_claims === ownList.body.length,
    `list=${ownList.body.length}; summary=${own.body.total_claims}`);

  const crossUser = await getSummary(users.seKA, `?month=${month}&user_id=${users.seTN}`);
  check('employee cannot include another employee in the monthly summary',
    crossUser.status === 200 && crossUser.body.total_claims === 0,
    `HTTP ${crossUser.status}; ${JSON.stringify(crossUser.body)}`);

  const manager = await getSummary(users.bhKA, `?month=${month}`);
  check('branch manager summary matches the existing branch-scoped expense list',
    manager.status === 200 && manager.body.total_claims === 3 && manager.body.total_amount === 200,
    `HTTP ${manager.status}; ${JSON.stringify(manager.body)}`);
  const outsideBranch = await getSummary(users.bhKA, `?month=${month}&user_id=${users.seTN}`);
  check('manager cannot expand summary scope with an out-of-branch user filter',
    outsideBranch.status === 200 && outsideBranch.body.total_claims === 0,
    `HTTP ${outsideBranch.status}; ${JSON.stringify(outsideBranch.body)}`);

  const previous = await getSummary(users.seKA, `?month=${previousMonth}`);
  check('summary excludes claims outside the selected month',
    previous.status === 200 && previous.body.total_claims === 1 && previous.body.total_amount === 700,
    `HTTP ${previous.status}; ${JSON.stringify(previous.body)}`);
  const invalid = await getSummary(users.seKA, '?month=2026-13');
  check('invalid month values are rejected', invalid.status === 400, `HTTP ${invalid.status}`);
}

run().catch((error) => check('suite completes', false, error.stack || error.message)).finally(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  await tb.runCleanups();
  console.log(`RESULT: ${passed} passed, ${failed} failed`);
  process.exitCode = failed === 0 && passed > 0 ? 0 : 1;
});
