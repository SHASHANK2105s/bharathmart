'use strict';

/**
 * 1 Dec 2026 (owner): attendance for every panel goes to the Super Admin; expense claims go to the Sales Head and the
 * Super Admin for approval. Isolated DB / server:
 *   A1. Employees of different panels punch in (Sales Engineer, Accounts, Production, Service Engineer).
 *   A2. The Super Admin's company day lists every active employee (dealers left out) with panel, status and totals;
 *       the HR Administrator may see it; a State Head / Sales Engineer may not.
 *   E1. A Sales Engineer's claim rings the Sales Head and the Super Admin.
 *   E2. The Sales Head approves it; a State Head cannot (Super Admin / Sales Head only); the Sales Head sees every
 *       state's claims; a claim by the Sales Head rings only the Super Admin and cannot be self-approved.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'attendance-expense-approvers', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function api(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) { } return { status: res.status, body: data };
}
const bells = (uid, type) => db.prepare('SELECT * FROM notifications WHERE user_id = ? AND type = ?').all(uid, type);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  const mk = (name, tier, state, scope = 'all_india') => db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at)
    VALUES (?, ?, 'x', 'staff', ?, ?, ?, ?, 1, 0, ?)`).run(name, `${name.toLowerCase().replace(/\s+/g, '.')}@aea.test`, tier, scope, state, state, now).lastInsertRowid;
  const SH = mk('Sales Head One', 'sales_head', 'Karnataka', 'state_wise');
  const HR = mk('HR Admin One', 'hr_admin', 'Karnataka');
  const DEALER = mk('Dealer One', 'dealer', 'Karnataka', 'self_leads_only');
  const SE = users.rajesh; const SE_TN = users.seTN; const SA = users.admin;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // A1-A2 attendance
  const punch = [SE, users.accounts, users.production, users.serviceKA];
  const codes = [];
  for (const u of punch) codes.push((await api('POST', '/attendance/check-in', { lat: 12.97, lng: 77.59 }, u)).status);
  check('A1 employees of four panels punch in', codes.every((c) => c === 201 || c === 200), JSON.stringify(codes));
  const day = await api('GET', `/attendance/company-day?date=${today}`, null, SA);
  const rowOf = (id) => day.body.rows.find((r) => r.user_id === id);
  check('A2 the Super Admin sees every active employee with panel, status and totals (dealers left out)',
    day.status === 200 && punch.every((u) => rowOf(u) && rowOf(u).status !== 'not_in') && rowOf(SH) && rowOf(SH).status === 'not_in' && !rowOf(DEALER)
    && rowOf(SE).panel === 'Sales Engineer' && rowOf(users.accounts).panel === 'Accounts' && day.body.totals.present === 4 && day.body.panels.length >= 4,
    JSON.stringify(day.body && day.body.totals));
  const hr = await api('GET', '/attendance/company-day', null, HR);
  const shk = await api('GET', '/attendance/company-day', null, users.shKA);
  const sev = await api('GET', '/attendance/company-day', null, SE);
  check('A2b the HR Administrator may see it; a State Head and a Sales Engineer may not', hr.status === 200 && shk.status === 403 && sev.status === 403, `${hr.status} ${shk.status} ${sev.status}`);

  // E1-E2 expenses
  const att = (u) => api('POST', '/attendance/check-in', {}, u);
  await att(SE_TN); await att(SH);
  const c1 = await api('POST', '/expenses', { visit_date: today, category: 'Travel', amount: 450, notes: 'Bus to customer' }, SE_TN);
  check('E1 a Sales Engineer\'s claim rings the Sales Head and the Super Admin', c1.status === 201 && bells(SH, 'expense_approval_needed').length === 1 && bells(SA, 'expense_approval_needed').length === 1, `${c1.status} ${JSON.stringify(c1.body).slice(0, 120)}`);
  const id1 = c1.body.id;
  const list = await api('GET', '/expenses', null, SH);
  const shSeesTn = (Array.isArray(list.body) ? list.body : (list.body.expenses || [])).some((e) => e.id === id1);
  const byStateHead = await api('PATCH', `/expenses/${id1}/status`, { status: 'approved' }, users.shKA);
  const byShead = await api('PATCH', `/expenses/${id1}/status`, { status: 'approved', notes: 'OK' }, SH);
  check('E2 the Sales Head sees a Tamil Nadu claim and approves it; a State Head cannot approve', shSeesTn && byStateHead.status === 403 && byShead.status === 200 && byShead.body.status === 'approved', `${shSeesTn} ${byStateHead.status} ${byShead.status}`);
  const c2 = await api('POST', '/expenses', { visit_date: today, category: 'Meals', amount: 300, notes: 'Lunch with dealer' }, SH);
  const self = await api('PATCH', `/expenses/${c2.body.id}/status`, { status: 'approved' }, SH);
  const saOk = await api('PATCH', `/expenses/${c2.body.id}/status`, { status: 'approved' }, SA);
  check('E2b the Sales Head\'s own claim rings only the Super Admin, cannot be self-approved, and the Super Admin approves it',
    c2.status === 201 && bells(SH, 'expense_approval_needed').length === 1 && bells(SA, 'expense_approval_needed').length === 2 && self.status === 403 && saOk.status === 200, `${c2.status} ${self.status} ${saOk.status}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
