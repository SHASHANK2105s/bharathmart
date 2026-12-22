const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const db = require('../db');
const { requireAuth, requireTier } = require('../middleware/auth');
const { getTeamUserIdsRecursive } = require('./branch-scope');
const { isLeadVisible } = require('./leads');
const { audit } = require('./audit-log');
const { evaluateExpensePolicy } = require('../services/workflow-calculations');
const { drivingDistance } = require('../services/google-maps-routes');

const router = express.Router();
router.use(requireAuth);

const UPLOAD_ROOT = require('../config/uploads').uploadPath('expenses');
fs.mkdirSync(UPLOAD_ROOT, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, UPLOAD_ROOT),
    filename: (req, file, cb) => {
      cb(null, `${Date.now()}-${file.originalname.replace(/[^a-zA-Z0-9.\-_]/g, '_')}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
});

// 1 Dec 2026 (owner): expense claims are approved by the Sales Head and the Super Admin (company-wide).
const EXPENSE_APPROVER_TIERS = ['super_admin', 'sales_head'];
const MANAGEMENT_TIERS = ['super_admin', 'sales_head', 'sales_director', 'state_head', 'branch_head', 'sales_manager', 'service_manager', 'hr_admin', 'accounts'];
const EXPENSE_CATEGORIES = ['Travel', 'Fuel', 'Lodging', 'Meals', 'Client Meeting', 'Toll', 'Daily Allowance', 'Other'];
// Daily allowance (4 Nov 2026): a per-day amount by role and city class, set as the "daily cap" of a Daily Allowance
// policy rate; the claim names the city class (metro / other) and is held to that day's allowance.
const CITY_CLASSES = ['metro', 'non_metro'];
let daColumnsReady = false;
function ensureDaColumns() {
  if (daColumnsReady) return;
  const pr = db.prepare('PRAGMA table_info(expense_policy_rates)').all().map((c) => c.name);
  if (pr.length && !pr.includes('city_class')) { try { db.exec("ALTER TABLE expense_policy_rates ADD COLUMN city_class TEXT NOT NULL DEFAULT '*'"); } catch (_) {} }
  const fe = db.prepare('PRAGMA table_info(field_expenses)').all().map((c) => c.name);
  if (fe.length && !fe.includes('city_class')) { try { db.exec('ALTER TABLE field_expenses ADD COLUMN city_class TEXT'); } catch (_) {} }
  daColumnsReady = true;
}
function isRealDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function findExpensePolicy(category, tier, date, cityClass = null) {
  ensureDaColumns();
  return db.prepare(`SELECT * FROM expense_policy_rates
    WHERE category=? AND is_active=1 AND employee_tier IN (?, '*') AND COALESCE(city_class, '*') IN (?, '*')
      AND effective_from<=? AND (effective_to IS NULL OR effective_to>=?)
    ORDER BY CASE WHEN employee_tier=? THEN 0 ELSE 1 END, CASE WHEN COALESCE(city_class, '*')=? THEN 0 ELSE 1 END, effective_from DESC, id DESC LIMIT 1`)
    .get(category, tier || '', cityClass || '*', date, date, tier || '', cityClass || '*');
}

router.get('/policy-rates', (req, res) => {
  if (req.user.role === 'admin' || MANAGEMENT_TIERS.includes(req.user.tier)) {
    return res.json(db.prepare('SELECT * FROM expense_policy_rates ORDER BY category,employee_tier,effective_from DESC').all());
  }
  const today = new Date().toISOString().slice(0, 10);
  return res.json(db.prepare(`SELECT * FROM expense_policy_rates WHERE is_active=1
    AND employee_tier IN (?, '*') AND effective_from<=? AND (effective_to IS NULL OR effective_to>=?)
    ORDER BY category, CASE WHEN employee_tier=? THEN 0 ELSE 1 END`)
    .all(req.user.tier || '', today, today, req.user.tier || ''));
});

router.post('/policy-rates', requireTier('super_admin', 'accounts'), (req, res) => {
  const category = String(req.body.category || '').trim();
  const tier = String(req.body.employee_tier || '*').trim();
  const effectiveFrom = String(req.body.effective_from || '').trim();
  const effectiveTo = String(req.body.effective_to || '').trim() || null;
  const perKm = Number(req.body.per_km_rate || 0);
  const dailyCap = req.body.daily_cap === '' || req.body.daily_cap == null ? null : Number(req.body.daily_cap);
  const receiptThreshold = req.body.receipt_threshold === '' || req.body.receipt_threshold == null ? null : Number(req.body.receipt_threshold);
  const cityClass = req.body.city_class ? String(req.body.city_class).trim() : '*';
  if (!EXPENSE_CATEGORIES.includes(category)) return res.status(400).json({ error: 'Select a supported expense category.' });
  if (cityClass !== '*' && !CITY_CLASSES.includes(cityClass)) return res.status(400).json({ error: 'City class must be metro, non_metro or * (all).' });
  if (category === 'Daily Allowance' && !(dailyCap > 0)) return res.status(400).json({ error: 'Enter the allowance per day (daily cap) for a Daily Allowance rate.' });
  ensureDaColumns();
  if (!isRealDate(effectiveFrom) || (effectiveTo && !isRealDate(effectiveTo))) return res.status(400).json({ error: 'Enter valid effective dates.' });
  if (effectiveTo && effectiveTo < effectiveFrom) return res.status(400).json({ error: 'End date cannot be before start date.' });
  if (!Number.isFinite(perKm) || perKm < 0 || perKm > 10000) return res.status(400).json({ error: 'Per-kilometre rate must be between 0 and 10,000.' });
  if ([dailyCap, receiptThreshold].some((value) => value != null && (!Number.isFinite(value) || value < 0 || value > 10000000))) return res.status(400).json({ error: 'Policy limits must be valid non-negative amounts.' });
  const now = Date.now();
  const result = db.prepare(`INSERT INTO expense_policy_rates
    (category,employee_tier,per_km_rate,daily_cap,receipt_threshold,effective_from,effective_to,is_active,created_by,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,1,?,?,?)`).run(category, tier, perKm, dailyCap, receiptThreshold, effectiveFrom, effectiveTo, req.user.id, now, now);
  if (cityClass !== '*') db.prepare('UPDATE expense_policy_rates SET city_class = ? WHERE id = ?').run(cityClass, result.lastInsertRowid);
  audit(req.user.id, 'expense_policy_rate_created', 'expense_policy_rate', String(result.lastInsertRowid), { category, employee_tier: tier, per_km_rate: perKm, daily_cap: dailyCap, city_class: cityClass });
  return res.status(201).json(db.prepare('SELECT * FROM expense_policy_rates WHERE id=?').get(result.lastInsertRowid));
});

function nextExpenseId() {
  return db.nextSequentialId('field_expenses', 'EXP-');
}

// Check if user has permission to manage/view target user's expenses
function canManageUserExpenses(manager, targetUser) {
  if (manager.role === 'admin' || manager.access_scope === 'all_india') return true;
  if (!MANAGEMENT_TIERS.includes(manager.tier)) return false;
  if (manager.access_scope === 'state_wise') return manager.state === targetUser.state;
  if (manager.access_scope === 'branch_wise') return manager.branch === targetUser.branch;
  if (manager.access_scope === 'team_wise') {
    const teamIds = getTeamUserIdsRecursive(manager.id);
    return teamIds.includes(Number(targetUser.id));
  }
  return false;
}

// Spec 7.2 (record ownership) and 6.4: only the people who approve or process claims (management tiers, which include
// Accounts, and the read-only management viewer) see other employees' claims, within their access scope. Everyone
// else (engineers, inside sales, coordinators...) sees only their own, even when their account is state- or branch-wide
// for customer records (role audit 25 Oct: a state-wide Service Engineer could list the whole state's claims).
const EXPENSE_OVERSIGHT_TIERS = [...MANAGEMENT_TIERS, 'management_viewer'];
function getExpenseScope(user) {
  if (user.role !== 'admin' && !EXPENSE_OVERSIGHT_TIERS.includes(user.tier)) return { clause: ' AND fe.user_id = ?', params: [user.id] };
  if (user.role === 'admin' || user.access_scope === 'all_india' || EXPENSE_APPROVER_TIERS.includes(user.tier)) return { clause: '', params: [] };
  if (user.access_scope === 'state_wise') return { clause: ' AND u.state = ?', params: [user.state] };
  if (user.access_scope === 'branch_wise') return { clause: ' AND u.branch = ?', params: [user.branch] };
  if (user.access_scope === 'team_wise') {
    const teamIds = getTeamUserIdsRecursive(user.id);
    return teamIds.length
      ? { clause: ` AND fe.user_id IN (${teamIds.map(() => '?').join(',')})`, params: teamIds }
      : { clause: ' AND 0 = 1', params: [] };
  }
  return { clause: ' AND fe.user_id = ?', params: [user.id] };
}

function currentExpenseMonth() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit',
  }).formatToParts(new Date());
  return `${parts.find((part) => part.type === 'year').value}-${parts.find((part) => part.type === 'month').value}`;
}

// Preview a driving distance for a field expense. No route cache is kept; requests
// are user-triggered to avoid unintentional Google Maps billing.
const routePreviewRequests = new Map();
router.post('/calculate-route-distance', async (req, res) => {
  const now = Date.now();
  const key = String(req.user.id);
  const recent = (routePreviewRequests.get(key) || []).filter((at) => now - at < 60_000);
  if (recent.length >= 10) return res.status(429).json({ error: 'Too many route checks. Wait a minute and try again.', code: 'ROUTE_PREVIEW_RATE_LIMIT' });
  recent.push(now);
  routePreviewRequests.set(key, recent);
  if (routePreviewRequests.size > 5000) {
    for (const [userId, times] of routePreviewRequests) if (!times.length || now - times[times.length - 1] > 60_000) routePreviewRequests.delete(userId);
  }
  try {
    const result = await drivingDistance({ origin: req.body?.origin, destination: req.body?.destination });
    return res.json(result);
  } catch (error) {
    return res.status(error.status || 502).json({ error: error.message, code: error.code || 'GOOGLE_MAPS_ROUTE_ERROR' });
  }
});

// GET /api/expenses/route-plan — Daily Field Visit Route Plan & Itinerary
router.get('/route-plan', (req, res) => {
  const targetDate = req.query.date || new Date().toISOString().slice(0, 10);
  let targetUserId = req.user.id;

  if (req.query.user_id) {
    const requestedId = parseInt(req.query.user_id, 10);
    const targetUser = db.prepare('SELECT * FROM users WHERE id = ?').get(requestedId);
    if (!targetUser) return res.status(404).json({ error: 'User not found' });
    if (requestedId !== req.user.id && !canManageUserExpenses(req.user, targetUser)) {
      return res.status(403).json({ error: 'Cannot view route plan outside your scope' });
    }
    targetUserId = requestedId;
  }

  const user = db.prepare('SELECT id, name, role, tier, state, branch FROM users WHERE id = ?').get(targetUserId);
  if (!user) return res.status(404).json({ error: 'User not found' });

  // 1. Service visits scheduled for this date
  const serviceVisits = db.prepare(`
    SELECT sv.id, sv.amc_id, sv.lead_id, sv.item, sv.scheduled_date, sv.status,
           l.name as customer_name, l.company, l.phone, l.city, l.state, 'Service Visit' as stop_type
    FROM service_visits sv
    LEFT JOIN leads l ON l.id = sv.lead_id
    WHERE sv.owner_id = ? AND sv.scheduled_date = ?
    ORDER BY sv.id ASC
  `).all(targetUserId, targetDate);

  // 2. Tasks / scheduled meetings / visits for this date
  const tasks = db.prepare(`
    SELECT t.id, t.lead_id, t.type, t.due_date, t.notes, t.status,
           l.name as customer_name, l.company, l.phone, l.city, l.state, t.type as stop_type
    FROM tasks t
    LEFT JOIN leads l ON l.id = t.lead_id
    WHERE t.owner_id = ? AND t.due_date = ?
    ORDER BY t.created_at ASC
  `).all(targetUserId, targetDate);

  // Combine stops
  const stops = [];
  serviceVisits.forEach((sv) => {
    stops.push({
      stop_number: stops.length + 1,
      source_id: sv.id,
      lead_id: sv.lead_id,
      type: sv.stop_type,
      title: `${sv.item || 'Service Visit'} - ${sv.customer_name || 'Customer'}`,
      customer_name: sv.customer_name,
      company: sv.company,
      phone: sv.phone,
      location: [sv.city, sv.state].filter(Boolean).join(', '),
      city: sv.city,
      state: sv.state,
      status: sv.status,
    });
  });

  tasks.forEach((t) => {
    stops.push({
      stop_number: stops.length + 1,
      source_id: t.id,
      lead_id: t.lead_id,
      type: t.stop_type,
      title: `${t.type}: ${t.notes || t.customer_name || 'Field Meeting'}`,
      customer_name: t.customer_name,
      company: t.company,
      phone: t.phone,
      location: [t.city, t.state].filter(Boolean).join(', '),
      city: t.city,
      state: t.state,
      status: t.status,
    });
  });

  // 3. Filed expenses for this date
  const expenses = db.prepare(`
    SELECT fe.*, l.name as lead_name
    FROM field_expenses fe
    LEFT JOIN leads l ON l.id = fe.lead_id
    WHERE fe.user_id = ? AND fe.visit_date = ?
    ORDER BY fe.created_at ASC
  `).all(targetUserId, targetDate);

  const totalExpenseAmount = expenses.reduce((sum, e) => sum + (e.amount || 0), 0);
  const totalDistance = expenses.reduce((sum, e) => sum + (e.distance_km || 0), 0);

  res.json({
    date: targetDate,
    user_id: user.id,
    user_name: user.name,
    tier: user.tier,
    state: user.state,
    stops_count: stops.length,
    stops,
    expenses,
    total_expense_amount: totalExpenseAmount,
    total_distance_km: totalDistance,
  });
});

// GET /api/expenses — List expenses with role & territory scoping
router.get('/', (req, res) => {
  let query = `
    SELECT fe.*, u.name as employee_name, u.role as employee_role, u.tier as employee_tier,
           u.state as employee_state, u.branch as employee_branch,
           l.name as lead_name, l.phone as lead_phone, l.city as lead_city,
           ap.name as approved_by_name, pe.policy_id, pe.allowed_amount, pe.policy_status, pe.policy_message
    FROM field_expenses fe
    JOIN users u ON u.id = fe.user_id
    LEFT JOIN leads l ON l.id = fe.lead_id
    LEFT JOIN users ap ON ap.id = fe.approved_by
    LEFT JOIN field_expense_policy_evaluations pe ON pe.expense_id=fe.id
    WHERE 1=1
  `;
  const params = [];

  const scope = getExpenseScope(req.user);
  query += scope.clause;
  params.push(...scope.params);

  // Filter params
  if (req.query.user_id) {
    query += ' AND fe.user_id = ?';
    params.push(parseInt(req.query.user_id, 10));
  }
  if (req.query.status) {
    query += ' AND fe.status = ?';
    params.push(req.query.status);
  }
  if (req.query.category) {
    query += ' AND fe.category = ?';
    params.push(req.query.category);
  }
  if (req.query.lead_id) {
    query += ' AND fe.lead_id = ?';
    params.push(req.query.lead_id);
  }
  if (req.query.from_date) {
    query += ' AND fe.visit_date >= ?';
    params.push(req.query.from_date);
  }
  if (req.query.to_date) {
    query += ' AND fe.visit_date <= ?';
    params.push(req.query.to_date);
  }

  query += ' ORDER BY fe.visit_date DESC, fe.created_at DESC';

  const rows = db.prepare(query).all(...params);
  res.json(rows);
});

// GET /api/expenses/monthly-summary — totals from the same visible claims as the expense list.
router.get('/monthly-summary', (req, res) => {
  const month = String(req.query.month || currentExpenseMonth());
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return res.status(400).json({ error: 'month must be a valid YYYY-MM calendar month' });
  }
  const requestedUser = req.query.user_id == null ? null : Number(req.query.user_id);
  if (requestedUser != null && (!Number.isInteger(requestedUser) || requestedUser <= 0)) {
    return res.status(400).json({ error: 'user_id must be a positive integer' });
  }

  const [year, monthNumber] = month.split('-').map(Number);
  const nextMonthDate = new Date(Date.UTC(year, monthNumber, 1));
  const nextMonth = `${nextMonthDate.getUTCFullYear()}-${String(nextMonthDate.getUTCMonth() + 1).padStart(2, '0')}`;
  const scope = getExpenseScope(req.user);
  const params = [`${month}-01`, `${nextMonth}-01`, ...scope.params];
  let query = `
    SELECT fe.category, fe.status, COUNT(*) AS claim_count, COALESCE(SUM(fe.amount), 0) AS amount
    FROM field_expenses fe
    JOIN users u ON u.id = fe.user_id
    WHERE fe.visit_date >= ? AND fe.visit_date < ?${scope.clause}
  `;
  if (requestedUser != null) {
    query += ' AND fe.user_id = ?';
    params.push(requestedUser);
  }
  query += ' GROUP BY fe.category, fe.status ORDER BY fe.category, fe.status';
  const rows = db.prepare(query).all(...params);

  const summary = {
    total_claims: 0,
    total_amount: 0,
    approved_claims: 0,
    approved_amount: 0,
    pending_claims: 0,
    pending_amount: 0,
    rejected_claims: 0,
    rejected_amount: 0,
  };
  const categories = new Map();
  for (const row of rows) {
    const count = Number(row.claim_count);
    const amount = Number(row.amount);
    summary.total_claims += count;
    summary.total_amount += amount;
    if (row.status === 'approved') {
      summary.approved_claims += count;
      summary.approved_amount += amount;
    } else if (row.status === 'pending') {
      summary.pending_claims += count;
      summary.pending_amount += amount;
    } else if (row.status === 'rejected') {
      summary.rejected_claims += count;
      summary.rejected_amount += amount;
    }

    const category = categories.get(row.category) || { category: row.category, claim_count: 0, amount: 0 };
    category.claim_count += count;
    category.amount += amount;
    categories.set(row.category, category);
  }
  return res.json({ month, ...summary, by_category: [...categories.values()] });
});

// GET /api/expenses/:id — Single expense details
// ---------------------------------------------------------------- budget vs actual (4 Nov 2026)
// A monthly expense budget per person (Super Admin / Accounts); actual = that month's claims that are not rejected or
// cancelled. Visible within the viewer's expense scope; a claim that takes someone past their budget is an important
// update for the Super Admin (services/sa-updates.js).
let budgetsReady = false;
function ensureBudgets() {
  if (budgetsReady) return;
  db.exec(`CREATE TABLE IF NOT EXISTS expense_budgets (
    user_id INTEGER NOT NULL, month TEXT NOT NULL, amount REAL NOT NULL, updated_by INTEGER, updated_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, month))`);
  budgetsReady = true;
}
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
function monthRange(month) {
  const [y, m] = month.split('-').map(Number); const n = new Date(Date.UTC(y, m, 1));
  return [`${month}-01`, `${n.getUTCFullYear()}-${String(n.getUTCMonth() + 1).padStart(2, '0')}-01`];
}
function budgetRows(viewer, month) {
  ensureBudgets();
  const [from, to] = monthRange(month);
  const scope = getExpenseScope(viewer);
  const people = db.prepare(`SELECT u.id, u.name, u.tier, u.state, u.branch FROM users u
    WHERE u.is_active = 1 AND (EXISTS (SELECT 1 FROM expense_budgets b WHERE b.user_id = u.id AND b.month = ?)
      OR EXISTS (SELECT 1 FROM field_expenses fe WHERE fe.user_id = u.id AND fe.visit_date >= ? AND fe.visit_date < ?))`
    + scope.clause.replace(/fe\.user_id/g, 'u.id') + ' ORDER BY u.name').all(month, from, to, ...scope.params);
  return people.map((p) => {
    const b = db.prepare('SELECT amount FROM expense_budgets WHERE user_id = ? AND month = ?').get(p.id, month);
    const a = db.prepare(`SELECT COALESCE(SUM(amount), 0) total, COALESCE(SUM(CASE WHEN status = 'approved' THEN amount ELSE 0 END), 0) approved
      FROM field_expenses WHERE user_id = ? AND visit_date >= ? AND visit_date < ? AND status NOT IN ('rejected', 'cancelled')`).get(p.id, from, to);
    const budget = b ? Number(b.amount) : null; const actual = Number(a.total) || 0;
    return { user_id: p.id, name: p.name, tier: p.tier, state: p.state, branch: p.branch, budget, actual, approved: Number(a.approved) || 0,
      used_pct: budget ? Math.round((actual / budget) * 100) : null, over: budget != null && actual > budget, remaining: budget != null ? Math.round((budget - actual) * 100) / 100 : null };
  });
}
router.get('/budgets', (req, res) => {
  const month = String(req.query.month || currentExpenseMonth());
  if (!MONTH_RE.test(month)) return res.status(400).json({ error: 'month must be YYYY-MM' });
  const rows = budgetRows(req.user, month);
  const total = rows.reduce((t, r) => ({ budget: t.budget + (r.budget || 0), actual: t.actual + r.actual }), { budget: 0, actual: 0 });
  res.json({ month, rows, total, can_edit: req.user.tier === 'super_admin' || req.user.role === 'admin' || req.user.tier === 'accounts' });
});
router.put('/budgets', requireTier('super_admin', 'accounts'), (req, res) => {
  ensureBudgets();
  const month = String((req.body || {}).month || ''); const userId = Number((req.body || {}).user_id); const amount = Number((req.body || {}).amount);
  if (!MONTH_RE.test(month)) return res.status(400).json({ error: 'month must be YYYY-MM' });
  if (!Number.isInteger(userId) || !db.prepare('SELECT 1 FROM users WHERE id = ?').get(userId)) return res.status(400).json({ error: 'Choose a valid employee' });
  if (!Number.isFinite(amount) || amount < 0 || amount > 10000000) return res.status(400).json({ error: 'Budget must be between 0 and 1,00,00,000' });
  const prev = db.prepare('SELECT amount FROM expense_budgets WHERE user_id = ? AND month = ?').get(userId, month);
  db.prepare(`INSERT INTO expense_budgets (user_id, month, amount, updated_by, updated_at) VALUES (?,?,?,?,?)
    ON CONFLICT(user_id, month) DO UPDATE SET amount = excluded.amount, updated_by = excluded.updated_by, updated_at = excluded.updated_at`).run(userId, month, amount, req.user.id, Date.now());
  audit(req.user.id, 'expense_budget_set', 'user', String(userId), { month, amount, previous: prev ? prev.amount : null });
  res.json({ ok: true, row: budgetRows({ ...req.user, role: 'admin' }, month).find((r) => r.user_id === userId) || null });
});

router.get('/:id', (req, res) => {
  const expense = db.prepare(`
    SELECT fe.*, u.name as employee_name, u.role as employee_role, u.tier as employee_tier,
           u.state as employee_state, u.branch as employee_branch,
           l.name as lead_name, l.phone as lead_phone, l.city as lead_city,
           ap.name as approved_by_name, pe.policy_id, pe.allowed_amount, pe.policy_status, pe.policy_message
    FROM field_expenses fe
    JOIN users u ON u.id = fe.user_id
    LEFT JOIN leads l ON l.id = fe.lead_id
    LEFT JOIN users ap ON ap.id = fe.approved_by
    LEFT JOIN field_expense_policy_evaluations pe ON pe.expense_id=fe.id
    WHERE fe.id = ?
  `).get(req.params.id);

  if (!expense) return res.status(404).json({ error: 'Expense not found' });

  // Authorization
  const targetUser = { id: expense.user_id, state: expense.employee_state, branch: expense.employee_branch };
  if (expense.user_id !== req.user.id && !canManageUserExpenses(req.user, targetUser)) {
    return res.status(403).json({ error: 'Expense outside your access scope' });
  }

  res.json(expense);
});

// POST /api/expenses — Submit a field expense
router.post('/', upload.single('receipt'), (req, res) => {
  const {
    visit_date,
    category,
    amount,
    notes,
    lead_id,
    route_start,
    route_destination,
    distance_km,
    advance_id,
  } = req.body;

  if (!EXPENSE_CATEGORIES.includes(String(category || ''))) return res.status(400).json({ error: 'Select a supported expense category.' });
  const numericAmount = parseFloat(amount);
  if (isNaN(numericAmount) || numericAmount <= 0) {
    return res.status(400).json({ error: 'A valid positive amount is required' });
  }

  const finalDate = visit_date || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  if (!isRealDate(finalDate)) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(400).json({ error: 'Visit date must be a valid calendar date.' });
  }
  const distance = distance_km === '' || distance_km == null ? null : Number(distance_km);
  if (distance != null && (!Number.isFinite(distance) || distance < 0 || distance > 100000)) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(400).json({ error: 'Distance must be between 0 and 100,000 km.' });
  }

  let finalLeadId = null;
  if (lead_id && String(lead_id).trim()) {
    const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(String(lead_id).trim());
    if (!lead || !isLeadVisible(lead, req.user)) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(403).json({ error: 'Linked customer or lead is not available in your access scope.' });
    }
    finalLeadId = lead.id;
  }

  let finalAdvanceId = null;
  const matchingTrips = db.prepare(`SELECT id FROM expense_advances WHERE user_id = ? AND kind = 'advance' AND cancelled_at IS NULL
    AND trip_date IS NOT NULL AND trip_date <= ? AND COALESCE(trip_end_date, trip_date) >= ? ORDER BY id`).all(req.user.id, finalDate, finalDate);
  if (advance_id && String(advance_id).trim()) {
    const advance = db.prepare(`SELECT id, user_id, kind, paid_on, trip_date, trip_end_date, cancelled_at FROM expense_advances WHERE id = ?`).get(Number(advance_id));
    if (!advance || Number(advance.user_id) !== Number(req.user.id) || advance.kind !== 'advance' || advance.cancelled_at) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(400).json({ error: 'Choose an active advance paid to you for this visit.' });
    }
    if (String(finalDate) < String(advance.paid_on)) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(400).json({ error: 'The visit date cannot be before the advance was paid.' });
    }
    if (advance.trip_date && (String(finalDate) < advance.trip_date || String(finalDate) > (advance.trip_end_date || advance.trip_date))) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(400).json({ error: 'This expense date is outside the field visit dates on the selected advance.' });
    }
    if (matchingTrips.length && !matchingTrips.some((x) => Number(x.id) === Number(advance.id))) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(400).json({ error: `Choose one of the office advances for this field visit: ${matchingTrips.map((x) => `#${x.id}`).join(', ')}.` });
    }
    finalAdvanceId = advance.id;
  } else {
    if (matchingTrips.length) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(400).json({ error: `Link this claim to an office advance for this field visit: ${matchingTrips.map((x) => `#${x.id}`).join(', ')}.` });
    }
  }

  const receiptPath = req.file ? `/uploads/expenses/${req.file.filename}` : null;
  const id = nextExpenseId();
  const now = Date.now();

  const expenseRecord = {
    id,
    user_id: req.user.id,
    lead_id: finalLeadId,
    visit_date: finalDate,
    category,
    amount: numericAmount,
    receipt_path: receiptPath,
    notes: notes || null,
    advance_id: finalAdvanceId,
    route_start: route_start || null,
    route_destination: route_destination || null,
    distance_km: distance,
    status: 'pending',
    approved_by: null,
    approved_at: null,
    created_at: now,
  };

  const claimCityClass = CITY_CLASSES.includes(String((req.body || {}).city_class || '')) ? String(req.body.city_class) : null;
  if (category === 'Daily Allowance' && !claimCityClass) return res.status(400).json({ error: 'Choose the city class (metro or other) for a daily allowance.' });
  const policy = findExpensePolicy(category, req.user.tier, finalDate, claimCityClass);
  if (category === 'Daily Allowance' && !policy) return res.status(400).json({ error: 'No daily allowance is set for your role and this city class. Ask Accounts or the Super Admin to add it.' });
  const priorDailyTotal = policy && policy.daily_cap != null
    ? Number(db.prepare(`SELECT COALESCE(SUM(amount),0) AS total FROM field_expenses
        WHERE user_id=? AND visit_date=? AND category=? AND status NOT IN ('rejected','cancelled')`).get(req.user.id, finalDate, category).total || 0)
    : 0;
  const effectivePolicy = policy && policy.daily_cap != null
    ? { ...policy, daily_cap: Math.max(0, Number(policy.daily_cap) - priorDailyTotal) }
    : policy;
  let evaluation;
  try {
    evaluation = evaluateExpensePolicy({ policy: effectivePolicy, amount: numericAmount, distanceKm: distance, hasReceipt: !!req.file });
  } catch (err) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(400).json({ error: err.message });
  }
  const saveExpense = db.transaction(() => {
  db.prepare(`
    INSERT INTO field_expenses (
      id, user_id, lead_id, visit_date, category, amount, receipt_path, notes, advance_id,
      route_start, route_destination, distance_km, status, approved_by, approved_at, created_at
    ) VALUES (
      @id, @user_id, @lead_id, @visit_date, @category, @amount, @receipt_path, @notes, @advance_id,
      @route_start, @route_destination, @distance_km, @status, @approved_by, @approved_at, @created_at
    )
  `).run(expenseRecord);
  if (claimCityClass) db.prepare('UPDATE field_expenses SET city_class = ? WHERE id = ?').run(claimCityClass, id);
  try {
    ensureBudgets();
    const bm = String(finalDate).slice(0, 7); const b = db.prepare('SELECT amount FROM expense_budgets WHERE user_id = ? AND month = ?').get(req.user.id, bm);
    if (b) {
      const [bf, bt] = monthRange(bm);
      const spent = Number(db.prepare(`SELECT COALESCE(SUM(amount), 0) t FROM field_expenses WHERE user_id = ? AND visit_date >= ? AND visit_date < ? AND status NOT IN ('rejected', 'cancelled')`).get(req.user.id, bf, bt).t) || 0;
      if (spent > Number(b.amount) && spent - numericAmount <= Number(b.amount)) audit(req.user.id, 'expense_budget_exceeded', 'user', String(req.user.id), { month: bm, budget: b.amount, spent });
    }
  } catch (_) { /* the budget check never blocks a claim */ }
  db.prepare(`INSERT INTO field_expense_policy_evaluations
    (expense_id,policy_id,requested_amount,allowed_amount,policy_status,policy_message,evaluated_at)
    VALUES (?,?,?,?,?,?,?)`).run(id, policy ? policy.id : null, evaluation.requested_amount, evaluation.allowed_amount,
      evaluation.policy_status, evaluation.policy_message, now);
  });
  try { saveExpense(); } catch (err) {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(500).json({ error: 'Could not save expense claim.' });
  }

  audit(req.user.id, 'expense_submitted', 'field_expenses', id, {
    category,
    amount: numericAmount,
    visit_date: finalDate,
    lead_id: finalLeadId,
    policy_status: evaluation.policy_status,
    allowed_amount: evaluation.allowed_amount,
    policy_message: evaluation.policy_message,
  });

  // 1 Dec 2026 (owner): every expense claim goes to the Sales Head and the Super Admin for approval (bell notice).
  try {
    const approvers = db.prepare(`SELECT id FROM users WHERE is_active = 1 AND tier IN (${EXPENSE_APPROVER_TIERS.map(() => '?').join(',')}) AND id != ?`).all(...EXPENSE_APPROVER_TIERS, req.user.id).map((r) => r.id);
    const { insertNotification } = require('./notifications');
    const amt = `Rs ${numericAmount.toLocaleString('en-IN')}`;
    approvers.forEach((uid) => insertNotification('expense_approval_needed', 0, { entity_id: `${id}:${uid}`, user_id: uid, lead_id: finalLeadId || null,
      title: `Expense claim to approve: ${req.user.name || 'an employee'} · ${amt}`, message: `${category} on ${finalDate}${evaluation.policy_status && evaluation.policy_status !== 'within_policy' ? ` · ${evaluation.policy_message || 'needs review'}` : ''}. Open Expenses to approve or reject.` }));
  } catch (e) { console.warn('[expenses] approver notification failed:', e.message); }

  const created = db.prepare(`
    SELECT fe.*, u.name as employee_name, l.name as lead_name, pe.policy_id, pe.allowed_amount, pe.policy_status, pe.policy_message
    FROM field_expenses fe
    JOIN users u ON u.id = fe.user_id
    LEFT JOIN leads l ON l.id = fe.lead_id
    LEFT JOIN field_expense_policy_evaluations pe ON pe.expense_id=fe.id
    WHERE fe.id = ?
  `).get(id);

  res.status(201).json(created);
});

function handleStatusUpdate(req, res) {
  // Company approval policy (services/approval-policy.js, 10 Nov 2026): only the Super Admin gives the final decision -
  // except expense claims, which the Sales Head also approves (1 Dec 2026, owner).
  const expenseApprover = EXPENSE_APPROVER_TIERS.includes(req.user.tier);
  { const ap = require('../services/approval-policy'); if (['approved', 'rejected'].includes((req.body || {}).status) && !expenseApprover && !ap.mayDecide(req.user, true)) return res.status(403).json({ error: ap.DENY_MESSAGE, code: ap.DENY_CODE }); }
  if (req.user.role !== 'admin' && !MANAGEMENT_TIERS.includes(req.user.tier)) {
    return res.status(403).json({ error: 'Only management tiers can approve or reject expenses' });
  }

  const expense = db.prepare(`
    SELECT fe.*, u.state as employee_state, u.branch as employee_branch
    FROM field_expenses fe
    JOIN users u ON u.id = fe.user_id
    WHERE fe.id = ?
  `).get(req.params.id);

  if (!expense) return res.status(404).json({ error: 'Expense not found' });

  const targetUser = { id: expense.user_id, state: expense.employee_state, branch: expense.employee_branch };
  if (!expenseApprover && !canManageUserExpenses(req.user, targetUser)) {
    return res.status(403).json({ error: 'Cannot manage expenses outside your territory' });
  }

  const { status, notes } = req.body;
  if (!['approved', 'rejected', 'pending'].includes(status)) {
    return res.status(400).json({ error: 'Status must be approved, rejected, or pending' });
  }
  // 1 Dec 2026: the employee sees the reason on the claim (and claims again), so a rejection needs one.
  if (status === 'rejected' && String(notes || '').trim().length < 3) {
    return res.status(400).json({ error: 'Write the reason for rejecting, so the employee can fix it.' });
  }

  if (status === 'approved' && Number(expense.user_id) === Number(req.user.id)) {
    return res.status(403).json({
      error: 'Self-approval of field expenses is forbidden (Separation of Duties)',
      code: 'SELF_APPROVAL_FORBIDDEN',
    });
  }

  const finLimit = req.user.financial_approval_limit;
  if (
    status === 'approved' &&
    req.user.role !== 'admin' && req.user.tier !== 'super_admin' &&
    finLimit !== null && finLimit !== undefined && Number.isFinite(Number(finLimit)) && Number(finLimit) >= 0 &&
    Number(expense.amount || 0) > Number(finLimit)
  ) {
    return res.status(403).json({
      error: `Expense amount ₹${Number(expense.amount || 0).toLocaleString('en-IN')} exceeds your financial approval limit of ₹${Number(finLimit).toLocaleString('en-IN')}.`,
      code: 'EXCEEDS_FINANCIAL_APPROVAL_LIMIT',
    });
  }

  const now = Date.now();
  const approvedBy = status === 'pending' ? null : req.user.id;
  const approvedAt = status === 'pending' ? null : now;

  let combinedNotes = expense.notes;
  if (notes) {
    combinedNotes = combinedNotes ? `${combinedNotes}\n[${req.user.name}]: ${notes}` : `[${req.user.name}]: ${notes}`;
  }

  db.prepare(`
    UPDATE field_expenses
    SET status = ?, approved_by = ?, approved_at = ?, notes = ?
    WHERE id = ?
  `).run(status, approvedBy, approvedAt, combinedNotes, expense.id);

  audit(req.user.id, `expense_${status}`, 'field_expenses', expense.id, {
    previous_status: expense.status,
    new_status: status,
    amount: expense.amount,
  });

  const updated = db.prepare(`
    SELECT fe.*, u.name as employee_name, ap.name as approved_by_name
    FROM field_expenses fe
    JOIN users u ON u.id = fe.user_id
    LEFT JOIN users ap ON ap.id = fe.approved_by
    WHERE fe.id = ?
  `).get(expense.id);

  // 20 Nov 2026 (audit): tell the person who claimed it. Before this, an approved or rejected claim reached nobody.
  if (['approved', 'rejected'].includes(status) && status !== expense.status && Number(expense.user_id) !== Number(req.user.id)) {
    try {
      const amt = `₹${Number(expense.amount || 0).toLocaleString('en-IN')}`;
      require('./notifications').insertNotification('expense_decision', 0, {
        entity_id: `${expense.id}:${status}:${now}`, lead_id: expense.lead_id || null, user_id: expense.user_id, due_at: null,
        title: `Expense ${expense.id} ${status === 'approved' ? 'approved' : 'rejected'}`,
        message: `Your ${expense.category || 'expense'} claim of ${amt} was ${status} by ${req.user.name}${notes ? `: ${String(notes).slice(0, 200)}` : '.'}`,
      });
    } catch (e) { console.warn('[expenses] decision notification failed:', e.message); }
  }

  res.json(updated);
}

// PATCH /api/expenses/:id/status — Approve or reject expense
router.patch('/:id/status', handleStatusUpdate);

// Alias: PATCH /api/expenses/:id/approve
router.patch('/:id/approve', (req, res) => {
  req.body = { status: 'approved', notes: req.body?.notes };
  handleStatusUpdate(req, res);
});

module.exports = router;
