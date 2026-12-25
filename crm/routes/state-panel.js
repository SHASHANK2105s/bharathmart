const express = require('express');
const db = require('../db');
const { requireAuth, requireTier } = require('../middleware/auth');
const { requireModulePermission } = require('../services/rbac-discount-engine');
const { canonicalState } = require('./settings');
const { pendingApprovalItems } = require('./orders');
const {
  resolveBranchScope, predicateFromScope, userPredicateFromScope, scopeLabel,
} = require('./branch-scope');

const router = express.Router();
router.use(requireAuth);
// Sales Manager and Branch Head reuse this exact panel — resolvePanelScope below locks every one
// of them to their own branch (or state) and never reads a caller-supplied branch/state/branch_id.
// Exported so GET /api/settings/my-permissions reports the same answer this guard gives (SP-22c).
const STATE_PANEL_TIERS = ['state_head', 'branch_head', 'sales_manager', 'super_admin'];
router.use(requireTier(STATE_PANEL_TIERS));

// Amount fields are free-text (e.g. "9,50,000" Indian-grouped) — same helper as routes/reports.js.
function parseAmount(value) {
  if (!value) return 0;
  const cleaned = String(value).replace(/[^0-9.]/g, '');
  return cleaned ? parseFloat(cleaned) || 0 : 0;
}

// parseAmount is EXACT for grouped digits ('9,50,000' -> 950000) but WRONG for shorthand a sales
// rep may type ('1.2 Cr' -> 1.2). Rather than silently reporting a wrong rupee total — the panel
// would look authoritative and be wrong — every money figure returned here is paired with an
// `*_approximate` flag so the UI can mark it as an estimate.
function amountIsApproximate(value) {
  const raw = String(value == null ? '' : value).trim();
  if (!raw) return false;
  return !/^[0-9][0-9,\s]*$/.test(raw);
}
const sumAmounts = (rows) => rows.reduce((sum, r) => sum + parseAmount(r.amount), 0);
const amountsApproximate = (rows) => rows.some((r) => amountIsApproximate(r.amount));

const sqlWhere = (pred) => (pred.sql ? ` WHERE ${pred.sql}` : '');
// For queries that already have a base WHERE (e.g. an extra status or role filter), the scope
// predicate has to be ANDed on. Appending sqlWhere() there would emit a second WHERE and produce
// a syntax error, which is exactly the kind of thing that turns into a 500 rather than a clear
// authorization failure — so the two forms are kept deliberately separate.
const sqlAnd = (pred) => (pred.sql ? ` AND ${pred.sql}` : '');
// 11 Dec 2026: "today" is the IST calendar date, the same as attendance check-ins (routes/attendance.js) and visit dates.
// It was the UTC date, so between 00:00 and 05:30 IST nobody showed as present and visit/callback "today" was yesterday.
const todayISO = () => require('../services/hrms-geo').getTodayKolkataISO();

// State Heads and Branch Heads are locked to their own branch (or state). super_admin is not
// defaulted to a state, because "all of India" is a meaningful view for them; they must name the
// state they want, matching how this panel has always behaved. The `kind`/`branchIds` result
// replaces the old state-only `resolveTargetState`, which is what let a branch_head see every
// branch in their state rather than just their own.
function resolvePanelScope(req) {
  const scope = resolveBranchScope(req.user);

  if (scope.unrestricted) {
    if (!req.query.state) return { error: 'state query parameter is required for super_admin' };
    const state = canonicalState(req.query.state);
    if (!state) return { error: 'Invalid state' };
    const rows = db.prepare('SELECT id, code, branch_name, state, city FROM branches WHERE state = ? ORDER BY branch_name').all(state);
    return {
      state,
      scope: {
        kind: 'state', unrestricted: false, branchIds: rows.map((r) => r.id), branches: rows,
        states: [state], primary: rows[0] || null,
      },
      adminTargeted: true,
    };
  }

  const state = scope.kind === 'branch'
    ? ((scope.primary && scope.primary.state) || req.user.state)
    : ((scope.states && scope.states[0]) || req.user.state);
  return { state, scope };
}

// Today / This Week / This Month / This Quarter / Custom Range, plus 'all' (the default, which
// reproduces the panel's original all-time behaviour exactly). Returned alongside every
// period-scoped figure so the UI can label the numbers it is showing.
function resolvePeriod(query) {
  const now = new Date();
  const dayStart = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime(); };
  const dayEnd = (d) => { const x = new Date(d); x.setHours(23, 59, 59, 999); return x.getTime(); };

  const key = String(query.period || 'all').toLowerCase();
  let from = null;
  let to = null;
  let label = 'All Time';

  if (key === 'today') {
    from = dayStart(now); to = dayEnd(now); label = 'Today';
  } else if (key === 'week') {
    const d = new Date(now);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    from = dayStart(d); to = dayEnd(now); label = 'This Week';
  } else if (key === 'month') {
    from = dayStart(new Date(now.getFullYear(), now.getMonth(), 1)); to = dayEnd(now); label = 'This Month';
  } else if (key === 'quarter') {
    from = dayStart(new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1)); to = dayEnd(now); label = 'This Quarter';
  } else if (key === 'custom' && query.from && query.to) {
    const f = new Date(query.from);
    const t = new Date(query.to);
    if (!Number.isNaN(f.getTime()) && !Number.isNaN(t.getTime())) {
      from = dayStart(f); to = dayEnd(t); label = `${String(query.from).slice(0, 10)} to ${String(query.to).slice(0, 10)}`;
    }
  }
  return { key, from, to, label, active: from != null };
}

// Backwards-compatible alias for resolvePanelScope. Every existing endpoint below still calls
// this and destructures `{ state }`, but it now also returns the resolved `scope`, so the same
// call both names the state for display and hands each endpoint the branch predicate it needs to
// actually filter. Kept as a named function so the intent at each call site stays obvious.
function resolveTargetState(req) {
  return resolvePanelScope(req);
}

// GET /api/state-panel/all — super_admin only: every operating state with its State Head and
// headline stats, so Admin can see all regions at a glance before drilling into one via
// ?state= on the routes below (router-level requireTier already allows state_head here too,
// but a State Head has no reason to see every other state's summary — restricted further).
router.get('/all', requireTier('super_admin'), (req, res) => {
  const branches = db.prepare('SELECT state FROM branches WHERE is_active = 1 ORDER BY state ASC').all();
  const rows = branches.map(({ state }) => {
    const stateHead = db.prepare("SELECT id, name FROM users WHERE state = ? AND tier = 'state_head' AND is_active = 1 LIMIT 1").get(state);
    const leads = db.prepare('SELECT id, status FROM leads WHERE state = ?').all(state);
    const leadIds = leads.map((l) => l.id);
    const won = leads.filter((l) => l.status === 'won').length;
    const closed = leads.filter((l) => ['won', 'lost'].includes(l.status)).length;
    const placeholders = leadIds.map(() => '?').join(',');
    const orders = leadIds.length ? db.prepare(`SELECT COUNT(*) as c FROM orders WHERE lead_id IN (${placeholders})`).get(...leadIds).c : 0;
    const teamSize = db.prepare("SELECT COUNT(*) as c FROM users WHERE state = ? AND role = 'staff' AND is_active = 1").get(state).c;
    return {
      state,
      state_head: stateHead ? stateHead.name : null,
      state_head_id: stateHead ? stateHead.id : null,
      team_size: teamSize,
      leads: leads.length,
      orders,
      conversion_rate: closed ? +((won / closed) * 100).toFixed(1) : 0,
    };
  });
  res.json(rows);
});

// GET /api/state-panel/overview — counts + conversion rate for one state, plus a `dashboard`
// block with the full State Head KPI set (State Head Panel Phase 2). Every number here is
// computed from leads/quotations/orders/amc/service_visits/users rows already scoped to this
// one state (never widened by any query param — resolveTargetState is the only source of
// `state`) — no new table, this is purely additive aggregation over existing data.
router.get('/overview', (req, res) => {
  const resolved = resolvePanelScope(req);
  if (resolved.error) return res.status(400).json({ error: resolved.error });
  const { state, scope } = resolved;
  const now = Date.now();
  const period = resolvePeriod(req.query);

  // Branch-scoped in SQL against the new branch_id index. The previous `WHERE state = ?` over a
  // full-table SELECT is what made a branch head see every branch in their state.
  const leadPred = predicateFromScope(scope, { table: 'leads', column: 'l' });
  const leads = db.prepare(`SELECT l.* FROM leads l${sqlWhere(leadPred)}`).all(...leadPred.params);
  const leadIds = leads.map((l) => l.id);
  const won = leads.filter((l) => l.status === 'won').length;
  const closed = leads.filter((l) => ['won', 'lost'].includes(l.status)).length;
  const inLeadIds = leadIds.length ? `IN (${leadIds.map(() => '?').join(',')})` : 'IN (NULL)';

  const orders = leadIds.length ? db.prepare(`SELECT * FROM orders WHERE lead_id ${inLeadIds}`).all(...leadIds) : [];
  const amcRows = leadIds.length ? db.prepare(`SELECT * FROM amc WHERE lead_id ${inLeadIds}`).all(...leadIds) : [];
  const visits = leadIds.length ? db.prepare(`SELECT * FROM service_visits WHERE lead_id ${inLeadIds}`).all(...leadIds) : [];
  const quotations = leadIds.length ? db.prepare(`SELECT * FROM quotations WHERE lead_id ${inLeadIds}`).all(...leadIds) : [];
  // Complaints are scoped by their OWN branch_id rather than through the lead join: a complaint
  // logged without a linked lead is exactly the one a branch head most needs to see, and a
  // lead-based filter would hide it.
  const complaintPred = predicateFromScope(scope, { table: 'service_complaints', column: 'c' });
  const complaintRows = db.prepare(`SELECT c.* FROM service_complaints c${sqlWhere(complaintPred)}`).all(...complaintPred.params);
  const teamPred = userPredicateFromScope(scope);
  const teamSize = db.prepare(`SELECT COUNT(*) c FROM users u WHERE u.role = 'staff' AND u.is_active = 1
      AND u.tier IN ('sales_engineer','service_engineer')${sqlAnd(teamPred)}`).get(...teamPred.params).c;
  const dealers = db.prepare("SELECT COUNT(*) as c FROM dealers WHERE status = 'active'").get().c;
  const conversionRate = closed ? +((won / closed) * 100).toFixed(1) : 0;

  const openQuotes = quotations.filter((q) => !['won', 'rejected', 'expired'].includes(q.status));
  const openComplaints = complaintRows.filter((c) => !['resolved', 'closed'].includes(c.status));
  // escalation_count is the only CUMULATIVE service-SLA breach signal. sla_breached_at is cleared
  // every time ownership moves to a backup engineer (db/schema.sql), so on its own it would
  // under-report a complaint that has already breached repeatedly.
  const serviceBreaches = openComplaints.filter((c) => c.escalation_count > 0 || (c.sla_due_at && c.sla_due_at < now));
  const periodFrom = period.from || 0;
  const periodTo = period.to || Number.MAX_SAFE_INTEGER;
  const periodLeads = period.active ? leads.filter((l) => l.created_at >= periodFrom && l.created_at <= periodTo) : leads;
  const periodWon = periodLeads.filter((l) => l.status === 'won').length;

  res.json({
    state,
    branch_label: scopeLabel(req.user),
    period,
    counts: { leads: leads.length, orders: orders.length, amc: amcRows.length, dealers },
    conversion_rate: conversionRate,
    dashboard: {
      total_leads: leads.length,
      new_leads: leads.filter((l) => l.status === 'new').length,
      active_leads: leads.filter((l) => ['assigned', 'contacted', 'quoted'].includes(l.status)).length,
      unassigned_leads: leads.filter((l) => !l.owner_id && !['won', 'lost'].includes(l.status)).length,
      active_followups: leads.filter((l) => l.callback_at && l.callback_at > now && !['won', 'lost'].includes(l.status)).length,
      overdue_calls: leads.filter((l) => l.callback_at && l.callback_at <= now && !['won', 'lost'].includes(l.status)).length,
      quotations_pending: openQuotes.length,
      quotation_value: sumAmounts(openQuotes),
      quotation_value_approximate: amountsApproximate(openQuotes),
      quotation_approvals_pending: quotations.filter((q) => q.approval_status === 'pending').length,
      orders: orders.length,
      revenue: sumAmounts(orders),
      revenue_approximate: amountsApproximate(orders),
      conversion_rate: conversionRate,
      pending_service_visits: visits.filter((v) => v.status !== 'completed').length,
      overdue_service_visits: visits.filter((v) => v.status !== 'completed' && new Date(v.scheduled_date).getTime() < now).length,
      open_service_complaints: openComplaints.length,
      service_sla_breaches: serviceBreaches.length,
      unassigned_service_complaints: openComplaints.filter((c) => !c.owner_id).length,
      amc_pending_renewal: amcRows.filter((a) => a.status === 'active' && a.expiry_date - now <= 30 * 86400000).length,
      active_amc: amcRows.filter((a) => a.status === 'active').length,
      employee_workload: teamSize,
      pending_tasks: leadIds.length
        ? db.prepare(`SELECT COUNT(*) as c FROM tasks WHERE status = 'open' AND lead_id ${inLeadIds}`).get(...leadIds).c
        : 0,
      // Same breach condition runSlaBreachSweep (routes/leads.js) uses to decide who to
      // reassign — this is a read-only count, it never mutates ownership.
      sla_breaches: leads.filter((l) => l.status === 'assigned' && l.sla_hours != null && l.assigned_at != null
        && now - l.assigned_at > l.sla_hours * 3600000).length,
      // Period-scoped volumes, reported separately from the all-time backlog above. A backlog KPI
      // that reset on "This Month" would misrepresent branch health, so only flow figures move.
      period: {
        key: period.key,
        label: period.label,
        leads: periodLeads.length,
        won: periodWon,
        conversion_rate: periodLeads.length ? +((periodWon / periodLeads.length) * 100).toFixed(1) : 0,
      },
    },
  });
});

// GET /api/state-panel/sales-overview — per-salesperson state table (State Sales Overview),
// plus the Sales Manager -> Salesperson hierarchy (Branch/State Head drill-down) via the
// additive users.manager_id column — a salesperson with no manager_id set just has
// manager_id/manager_name = null, exactly as before this column existed.
router.get('/sales-overview', (req, res) => {
  const resolved = resolvePanelScope(req);
  if (resolved.error) return res.status(400).json({ error: resolved.error });
  const { state, scope } = resolved;
  const now = Date.now();

  const userPred = userPredicateFromScope(scope);
  const salesManagers = db.prepare(
    `SELECT u.id, u.name, u.is_active FROM users u WHERE u.tier = 'sales_manager' AND u.is_active = 1${sqlAnd(userPred)}`
  ).all(...userPred.params);
  const managerNameById = new Map(salesManagers.map((m) => [m.id, m.name]));

  const staff = db.prepare(
    `SELECT u.id, u.name, u.is_active, u.manager_id FROM users u WHERE u.tier = 'sales_engineer'${sqlAnd(userPred)} ORDER BY u.name COLLATE NOCASE`
  ).all(...userPred.params);
  const leadPred = predicateFromScope(scope, { table: 'leads', column: 'l' });
  const leads = db.prepare(`SELECT l.* FROM leads l${sqlWhere(leadPred)}`).all(...leadPred.params);
  const leadIds = leads.map((l) => l.id);
  const inLeadIds = leadIds.length ? `IN (${leadIds.map(() => '?').join(',')})` : 'IN (NULL)';
  const quotations = leadIds.length ? db.prepare(`SELECT * FROM quotations WHERE lead_id ${inLeadIds}`).all(...leadIds) : [];
  const orders = leadIds.length ? db.prepare(`SELECT * FROM orders WHERE lead_id ${inLeadIds}`).all(...leadIds) : [];

  const salespeople = staff.map((s) => {
    const mine = leads.filter((l) => l.owner_id === s.id);
    const mineIds = new Set(mine.map((l) => l.id));
    const won = mine.filter((l) => l.status === 'won').length;
    const closed = mine.filter((l) => ['won', 'lost'].includes(l.status)).length;
    const open = mine.filter((l) => !['won', 'lost'].includes(l.status));
    return {
      id: s.id,
      name: s.name,
      is_active: s.is_active,
      manager_id: s.manager_id || null,
      manager_name: s.manager_id ? (managerNameById.get(s.manager_id) || null) : null,
      assigned: mine.length,
      contacted: mine.filter((l) => ['contacted', 'quoted', 'won', 'lost'].includes(l.status)).length,
      follow_ups: open.filter((l) => l.callback_at).length,
      // "interested_followup" is the disposition a rep logs when a customer wants to keep
      // talking but hasn't asked for a quotation yet — the closest existing signal to "interested".
      interested: mine.filter((l) => l.disposition === 'interested_followup').length,
      quotations: quotations.filter((q) => mineIds.has(q.lead_id)).length,
      orders: orders.filter((o) => mineIds.has(o.lead_id)).length,
      conversion_rate: closed ? +((won / closed) * 100).toFixed(1) : 0,
      pending_workload: open.filter((l) => !l.disposition || (l.callback_at && l.callback_at <= now)).length,
      overdue_workload: open.filter((l) => l.callback_at && l.callback_at < now).length,
    };
  }).sort((a, b) => b.assigned - a.assigned);

  res.json({ state, salespeople, sales_managers: salesManagers });
});

// GET /api/state-panel/workload — per-employee workload/capacity (Employee Workload section).
// 10 Dec 2026: there is no workload cap any more, so no capacity column; status flags overdue work instead.
router.get('/workload', (req, res) => {
  const resolved = resolvePanelScope(req);
  if (resolved.error) return res.status(400).json({ error: resolved.error });
  const { state, scope } = resolved;
  const now = Date.now();
  const today = todayISO();

  const userPred = userPredicateFromScope(scope);
  const members = db.prepare(
    `SELECT u.id, u.name, u.tier, u.is_active FROM users u WHERE u.role = 'staff' AND u.tier IN ('sales_engineer','service_engineer')${sqlAnd(userPred)} ORDER BY u.name COLLATE NOCASE`
  ).all(...userPred.params);
  const memberIds = members.map((m) => m.id);
  const inIds = memberIds.length ? `IN (${memberIds.map(() => '?').join(',')})` : 'IN (NULL)';

  // One batched attendance query instead of one per member. The previous shape issued 2N+2
  // statements for N team members — an N+1 on a screen that loads on every dashboard refresh.
  const presence = db.prepare(`SELECT user_id, status FROM attendance WHERE work_date = ? AND user_id ${inIds}`).all(today, ...memberIds);
  const activeToday = new Set(presence.filter((p) => p.status === 'checked_in').map((p) => p.user_id));
  const onBreakToday = new Set(presence.filter((p) => p.status === 'on_break').map((p) => p.user_id));

  const workload = members.map((m) => {
    let pending = 0, overdue = 0, todayCount = 0;
    if (m.tier === 'sales_engineer') {
      const mine = db.prepare("SELECT disposition, callback_at FROM leads WHERE owner_id = ? AND status NOT IN ('won','lost')").all(m.id);
      pending = mine.filter((l) => !l.disposition || (l.callback_at && l.callback_at <= now)).length;
      overdue = mine.filter((l) => l.callback_at && l.callback_at < now).length;
      todayCount = mine.filter((l) => l.callback_at && new Date(l.callback_at).toISOString().slice(0, 10) === today).length;
    } else {
      const mine = db.prepare("SELECT scheduled_date, status FROM service_visits WHERE owner_id = ?").all(m.id).filter((v) => v.status !== 'completed');
      pending = mine.length;
      overdue = mine.filter((v) => v.scheduled_date < today).length;
      todayCount = mine.filter((v) => v.scheduled_date === today).length;
    }
    // With the cap blank, `pending >= null` used to mark everyone 'overloaded'. Now: overdue work needs attention.
    const status = overdue > 0 ? 'has_overdue' : 'normal';
    return {
      id: m.id, name: m.name, tier: m.tier, is_active: !!m.is_active, active_today: activeToday.has(m.id),
      on_break: onBreakToday.has(m.id),
      availability_status: !m.is_active ? 'Inactive' : (onBreakToday.has(m.id) ? 'On Break' : (activeToday.has(m.id) ? 'Active' : 'Not Checked In')),
      pending, overdue, today: todayCount, status,
    };
  });

  res.json({ state, workload });
});

// GET /api/state-panel/alerts — "Attention Required": only meaningful, actionable exceptions
// for this state, each pointing at the screen+filter that already shows the underlying records
// (no new screen invented for these — reuses Enquiries/Quotations/Orders/Reminders/AMC/Team).
router.get('/alerts', (req, res) => {
  const resolved = resolvePanelScope(req);
  if (resolved.error) return res.status(400).json({ error: resolved.error });
  const { state, scope } = resolved;
  const now = Date.now();
  const today = todayISO();

  const leadPred = predicateFromScope(scope, { table: 'leads', column: 'l' });
  const leads = db.prepare(`SELECT l.* FROM leads l${sqlWhere(leadPred)}`).all(...leadPred.params);
  const leadIds = leads.map((l) => l.id);
  const inLeadIds = leadIds.length ? `IN (${leadIds.map(() => '?').join(',')})` : 'IN (NULL)';
  const open = leads.filter((l) => !['won', 'lost'].includes(l.status));
  const alerts = [];

  // 10 Dec 2026: the per-engineer "over the workload cap" alert went with the cap (there is no cap).

  const overdueCalls = open.filter((l) => l.callback_at && l.callback_at <= now);
  if (overdueCalls.length) alerts.push({ level: 'danger', title: `${overdueCalls.length} overdue call${overdueCalls.length === 1 ? '' : 's'}`, sub: 'Callback time has already passed', view: 'enquiries', quick: 'overdue' });

  const unassigned = open.filter((l) => !l.owner_id);
  if (unassigned.length) alerts.push({ level: 'warn', title: `${unassigned.length} unassigned lead${unassigned.length === 1 ? '' : 's'}`, sub: 'No owner yet', view: 'enquiries', status: 'new' });

  const missed = open.filter((l) => l.callback_at && now - l.callback_at > 86400000);
  if (missed.length) alerts.push({ level: 'danger', title: `${missed.length} missed callback${missed.length === 1 ? '' : 's'}`, sub: 'More than a day overdue', view: 'enquiries', quick: 'overdue' });

  const visits = leadIds.length ? db.prepare(`SELECT * FROM service_visits WHERE lead_id ${inLeadIds}`).all(...leadIds) : [];
  const overdueVisits = visits.filter((v) => v.status !== 'completed' && v.scheduled_date < today);
  if (overdueVisits.length) alerts.push({ level: 'danger', title: `${overdueVisits.length} overdue service visit${overdueVisits.length === 1 ? '' : 's'}`, sub: 'Past scheduled date', view: 'reminders' });

  // Scoped by the complaint's own branch_id, not the lead join — see /overview.
  const complaintPred = predicateFromScope(scope, { table: 'service_complaints', column: 'c' });
  const complaintRows = db.prepare(`SELECT c.* FROM service_complaints c${sqlWhere(complaintPred)}`).all(...complaintPred.params);
  const openComplaints = complaintRows.filter((c) => !['resolved', 'closed'].includes(c.status));
  const unassignedComplaints = openComplaints.filter((c) => !c.owner_id);
  if (unassignedComplaints.length) alerts.push({ level: 'warn', title: `${unassignedComplaints.length} unassigned service complaint${unassignedComplaints.length === 1 ? '' : 's'}`, sub: 'No field engineer assigned', view: 'servicecomplaints' });
  // escalation_count, not sla_breached_at — the latter is cleared on every reassignment.
  const escalated = openComplaints.filter((c) => c.escalation_count > 0);
  if (escalated.length) alerts.push({ level: 'danger', title: `${escalated.length} service complaint${escalated.length === 1 ? '' : 's'} past SLA`, sub: 'Escalated after SLA breach', view: 'servicecomplaints' });
  const criticalOpen = openComplaints.filter((c) => c.priority === 'urgent');
  if (criticalOpen.length) alerts.push({ level: 'danger', title: `${criticalOpen.length} urgent complaint${criticalOpen.length === 1 ? '' : 's'} open`, sub: 'Urgent priority', view: 'servicecomplaints' });

  const quotations = leadIds.length ? db.prepare(`SELECT * FROM quotations WHERE lead_id ${inLeadIds}`).all(...leadIds) : [];
  const quoteFollowups = quotations.filter((q) => q.next_followup_at && q.next_followup_at <= now && !['won', 'rejected', 'expired'].includes(q.status));
  if (quoteFollowups.length) alerts.push({ level: 'warn', title: `${quoteFollowups.length} quotation follow-up${quoteFollowups.length === 1 ? '' : 's'} due`, sub: 'Awaiting next contact', view: 'quotations' });
  const awaitingApproval = quotations.filter((q) => q.approval_status === 'pending');
  if (awaitingApproval.length) alerts.push({ level: 'warn', title: `${awaitingApproval.length} quotation${awaitingApproval.length === 1 ? '' : 's'} awaiting approval`, sub: 'Needs your review', view: 'quotations' });

  const ordersReceived = leadIds.length ? db.prepare(`SELECT * FROM orders WHERE stage = 'Order Received' AND lead_id ${inLeadIds}`).all(...leadIds) : [];
  const blocked = ordersReceived.filter((o) => pendingApprovalItems(o.id).length > 0);
  if (blocked.length) alerts.push({ level: 'warn', title: `${blocked.length} order${blocked.length === 1 ? '' : 's'} blocked in approval`, sub: 'Technical approval pending', view: 'orders' });

  const amcRows = leadIds.length ? db.prepare(`SELECT * FROM amc WHERE lead_id ${inLeadIds}`).all(...leadIds) : [];
  const renewalDue = amcRows.filter((a) => a.status === 'active' && a.expiry_date - now <= 30 * 86400000);
  if (renewalDue.length) alerts.push({ level: 'warn', title: `${renewalDue.length} AMC renewal${renewalDue.length === 1 ? '' : 's'} approaching`, sub: 'Within 30 days', view: 'amc' });

  res.json({ state, alerts });
});

// GET /api/state-panel/pending — the three pending queues, filtered to this state's
// leads/orders (order approvals, feedback) or this state's requesters (spare requests).
router.get('/pending', (req, res) => {
  const resolved = resolvePanelScope(req);
  if (resolved.error) return res.status(400).json({ error: resolved.error });
  const { state, scope } = resolved;

  const leadPred = predicateFromScope(scope, { table: 'leads', column: 'l' });
  const leadIds = db.prepare(`SELECT l.id FROM leads l${sqlWhere(leadPred)}`).all(...leadPred.params).map((l) => l.id);
  const inLeadIds = leadIds.length ? `IN (${leadIds.map(() => '?').join(',')})` : 'IN (NULL)';

  const orderApprovals = leadIds.length
    ? db.prepare(`
        SELECT o.id, o.item, o.lead_id, l.name as lead_name FROM orders o
        LEFT JOIN leads l ON l.id = o.lead_id
        WHERE o.stage = 'Order Received' AND o.lead_id ${inLeadIds}
      `).all(...leadIds).filter((o) => pendingApprovalItems(o.id).length > 0)
    : [];

  // Requesters are staff, so they are scoped through the users predicate, not the leads one.
  const userPred = userPredicateFromScope(scope);
  const spareRequests = db.prepare(`
      SELECT r.id, r.part_id, r.qty, r.requested_by, p.name as part_name FROM spare_part_requests r
      LEFT JOIN spare_parts p ON p.id = r.part_id
      JOIN users u ON u.id = r.requested_by
      WHERE r.status = 'pending'${sqlAnd(userPred)}
    `).all(...userPred.params);

  const spareDiscountRequests = req.user.tier === 'state_head' && state
    ? db.prepare(`SELECT r.id, r.qty, r.requested_discount_pct, r.list_unit_price, r.created_at,
          p.name AS part_name, l.name AS lead_name, l.company AS lead_company, u.name AS requester_name
        FROM spare_discount_requests r
        LEFT JOIN spare_parts p ON p.id = r.part_id
        LEFT JOIN leads l ON l.id = r.lead_id
        LEFT JOIN users u ON u.id = r.requested_by
        WHERE r.status = 'pending_state_head' AND lower(trim(r.customer_state)) = lower(trim(?))
        ORDER BY r.created_at ASC LIMIT 100`).all(state)
    : [];

  const feedbackRequests = leadIds.length
    ? db.prepare(`
        SELECT f.id, f.kind, f.lead_id, l.name as lead_name FROM feedback_requests f
        LEFT JOIN leads l ON l.id = f.lead_id
        WHERE f.status = 'pending' AND f.lead_id ${inLeadIds}
      `).all(...leadIds)
    : [];

  res.json({
    state,
    order_approvals: orderApprovals,
    spare_requests: spareRequests,
    spare_discount_requests: spareDiscountRequests,
    feedback_requests: feedbackRequests,
  });
});

// GET /api/state-panel/team — team roster with today's attendance status.
router.get('/team', (req, res) => {
  const resolved = resolvePanelScope(req);
  if (resolved.error) return res.status(400).json({ error: resolved.error });
  const { state, scope } = resolved;
  const today = todayISO();

  const userPred = userPredicateFromScope(scope);
  const members = db.prepare(`SELECT u.id, u.name, u.email, u.tier, u.is_active, u.manager_id,
      u.assigned_cities, u.assigned_products, u.branch_id, u.branch
      FROM users u WHERE u.role = 'staff'${sqlAnd(userPred)} ORDER BY u.name COLLATE NOCASE`).all(...userPred.params);
  const memberIds = members.map((m) => m.id);
  const inIds = memberIds.length ? `IN (${memberIds.map(() => '?').join(',')})` : 'IN (NULL)';

  // Batched: one query for the whole roster instead of one per member.
  const attendanceRows = memberIds.length
    ? db.prepare(`SELECT user_id, status, check_in_at, check_out_at, breaks FROM attendance WHERE work_date = ? AND user_id ${inIds}`).all(today, ...memberIds)
    : [];
  const attendanceByUser = new Map(attendanceRows.map((a) => [a.user_id, a]));

  const team = members.map((m) => {
    const att = attendanceByUser.get(m.id);
    const breaks = JSON.parse((att && att.breaks) || '[]');
    const currentBreak = breaks.length && breaks[breaks.length - 1].end == null ? breaks[breaks.length - 1] : null;
    return {
      ...m,
      attendance_status: att ? att.status : 'not_checked_in',
      check_in_at: att ? att.check_in_at : null,
      check_out_at: att ? att.check_out_at : null,
      break_type: currentBreak ? currentBreak.type : null,
      break_started_at: currentBreak ? currentBreak.start : null,
      expected_return: currentBreak ? currentBreak.expected_end : null,
    };
  });
  res.json({ state, team });
});

// GET /api/state-panel/pipeline — Enquiry → Qualified → Quotation → Order → Closed.
//
// There is no `qualified` status in this schema, so "qualified" is an interpretation: a lead that
// has progressed past first contact (status contacted/quoted/won, or a logged disposition). Stated
// explicitly because it is derived, not a stored column. Quotation and Order membership is factual
// — a quotation row exists, or an order row exists.
router.get('/pipeline', (req, res) => {
  const resolved = resolvePanelScope(req);
  if (resolved.error) return res.status(400).json({ error: resolved.error });
  const { state, scope } = resolved;
  const period = resolvePeriod(req.query);

  const leadPred = predicateFromScope(scope, { table: 'leads', column: 'l' });
  const dateClause = period.active ? ' AND l.created_at BETWEEN ? AND ?' : '';
  const dateParams = period.active ? [period.from, period.to] : [];
  const leads = db.prepare(`SELECT l.* FROM leads l${sqlWhere(leadPred)}${dateClause}`).all(...leadPred.params, ...dateParams);

  const leadIds = leads.map((l) => l.id);
  const inLeadIds = leadIds.length ? `IN (${leadIds.map(() => '?').join(',')})` : 'IN (NULL)';
  const quoteRows = leadIds.length ? db.prepare(`SELECT * FROM quotations WHERE lead_id ${inLeadIds}`).all(...leadIds) : [];
  const orderRows = leadIds.length ? db.prepare(`SELECT * FROM orders WHERE lead_id ${inLeadIds}`).all(...leadIds) : [];
  const quotedLeadIds = new Set(quoteRows.map((q) => q.lead_id));
  const orderedLeadIds = new Set(orderRows.map((q) => q.lead_id));
  const openQuoteRows = quoteRows.filter((q) => !['won', 'rejected', 'expired'].includes(q.status));
  const qualified = leads.filter((l) => ['contacted', 'quoted', 'won'].includes(l.status) || l.disposition != null);
  const won = leads.filter((l) => l.status === 'won').length;
  const lost = leads.filter((l) => l.status === 'lost').length;

  res.json({
    state,
    period,
    stages: [
      { key: 'enquiry', label: 'Enquiries', count: leads.length, value: 0 },
      { key: 'qualified', label: 'Qualified', count: qualified.length, value: 0 },
      { key: 'quotation', label: 'Quotation', count: quotedLeadIds.size, value: sumAmounts(openQuoteRows), value_approximate: amountsApproximate(openQuoteRows) },
      { key: 'order', label: 'Order', count: orderedLeadIds.size, value: sumAmounts(orderRows), value_approximate: amountsApproximate(orderRows) },
      { key: 'closed', label: 'Closed', count: won + lost, value: sumAmounts(orderRows), value_approximate: amountsApproximate(orderRows) },
    ],
    // Drop-off between stages, guarded against division by zero rather than rendering NaN%.
    conversion: {
      enquiry_to_qualified: leads.length ? +((qualified.length / leads.length) * 100).toFixed(1) : 0,
      quotation_to_order: quotedLeadIds.size ? +((orderedLeadIds.size / quotedLeadIds.size) * 100).toFixed(1) : 0,
      won: won, lost: lost,
    },
  });
});

// GET /api/state-panel/service — monitoring snapshot for service complaints, AMC and
// installations. Read-only by design: the branch head watches these, the service engineer and the
// escalation sweep act on them. Nothing here grants a field-service control.
router.get('/service', (req, res) => {
  const resolved = resolvePanelScope(req);
  if (resolved.error) return res.status(400).json({ error: resolved.error });
  const { state, scope } = resolved;
  const now = Date.now();
  const today = todayISO();

  const complaintPred = predicateFromScope(scope, { table: 'service_complaints', column: 'c' });
  const complaints = db.prepare(`
    SELECT c.id, c.name, c.city, c.state, c.branch, c.priority, c.status, c.owner_id, c.lead_id,
           c.created_at, c.sla_due_at, c.escalation_count, u.name AS owner_name
      FROM service_complaints c
      LEFT JOIN users u ON u.id = c.owner_id
    ${sqlWhere(complaintPred)}
    ORDER BY (CASE c.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 ELSE 2 END), c.created_at ASC
  `).all(...complaintPred.params);

  const open = complaints.filter((c) => !['resolved', 'closed'].includes(c.status));
  const breached = open.filter((c) => c.escalation_count > 0 || (c.sla_due_at && c.sla_due_at < now));
  const overdue = open.filter((c) => c.sla_due_at && c.sla_due_at < now);

  const leadPred = predicateFromScope(scope, { table: 'leads', column: 'l' });
  const leadIds = db.prepare(`SELECT l.id FROM leads l${sqlWhere(leadPred)}`).all(...leadPred.params).map((l) => l.id);
  const inLeadIds = leadIds.length ? `IN (${leadIds.map(() => '?').join(',')})` : 'IN (NULL)';
  const visits = leadIds.length ? db.prepare(`SELECT * FROM service_visits WHERE lead_id ${inLeadIds}`).all(...leadIds) : [];
  const amcRows = leadIds.length ? db.prepare(`SELECT * FROM amc WHERE lead_id ${inLeadIds}`).all(...leadIds) : [];
  const orders = leadIds.length ? db.prepare(`SELECT * FROM orders WHERE lead_id ${inLeadIds}`).all(...leadIds) : [];

  const activeAmc = amcRows.filter((a) => a.status === 'active');
  const pendingVisits = visits.filter((v) => v.status !== 'completed');
  const overdueVisits = pendingVisits.filter((v) => v.scheduled_date < today);
  const pendingInstallations = orders.filter((o) => o.installation_status !== 'completed');

  res.json({
    state,
    service: {
      open_complaints: open.length,
      overdue_complaints: overdue.length,
      sla_breaches: breached.length,
      critical_complaints: open.filter((c) => c.priority === 'urgent').length,
      unassigned_complaints: open.filter((c) => !c.owner_id).length,
      resolved_30d: complaints.filter((c) => ['resolved', 'closed'].includes(c.status) && (c.resolved_at || 0) > now - 30 * 86400000).length,
    },
    amc: {
      active: activeAmc.length,
      expiring_30d: activeAmc.filter((a) => a.expiry_date - now <= 30 * 86400000 && a.expiry_date >= now).length,
      expired: amcRows.filter((a) => a.expiry_date < now && a.status === 'active').length,
      renewal_pending: amcRows.filter((a) => a.renewal_disposition === 'pending').length,
      service_visits_pending: pendingVisits.length,
      service_visits_overdue: overdueVisits.length,
    },
    installations: { pending: pendingInstallations.length },
    complaints: open.slice(0, 50).map((c) => ({
      id: c.id, customer: c.name, city: c.city, owner: c.owner_name, priority: c.priority, status: c.status,
      age_days: Math.max(0, Math.floor((now - c.created_at) / 86400000)),
      sla_due_at: c.sla_due_at, escalation_count: c.escalation_count, lead_id: c.lead_id,
    })),
  });
});

// GET /api/state-panel/workforce — compact attendance summary. Attendance has NO branch column,
// so scope is always resolved through users first; counting company-wide attendance and
// filtering in the browser would leak the exact numbers this endpoint exists to keep branch-local.
router.get('/workforce', (req, res) => {
  const resolved = resolvePanelScope(req);
  if (resolved.error) return res.status(400).json({ error: resolved.error });
  const { state, scope } = resolved;
  const today = todayISO();

  const userPred = userPredicateFromScope(scope);
  const members = db.prepare(`SELECT u.id, u.name, u.tier, u.is_active, u.availability_status
      FROM users u WHERE u.role = 'staff' AND u.is_active = 1${sqlAnd(userPred)}`).all(...userPred.params);
  const memberIds = members.map((m) => m.id);
  const inIds = memberIds.length ? `IN (${memberIds.map(() => '?').join(',')})` : 'IN (NULL)';
  const rows = memberIds.length
    ? db.prepare(`SELECT user_id, status FROM attendance WHERE work_date = ? AND user_id ${inIds}`).all(today, ...memberIds)
    : [];

  const summary = { team_size: members.length, present: 0, on_break: 0, checked_out: 0, not_checked_in: 0 };
  const byUser = new Map();
  rows.forEach((r) => byUser.set(r.user_id, r.status));
  members.forEach((m) => {
    const st = byUser.get(m.id);
    if (st === 'checked_in') summary.present += 1;
    else if (st === 'on_break') summary.on_break += 1;
    else if (st === 'checked_out') summary.checked_out += 1;
    else summary.not_checked_in += 1;
  });

  res.json({ state, work_date: today, summary, exceptions: summary.not_checked_in });
});

// GET /api/state-panel/quotations — branch quotation monitoring with pending-since ageing plus
// the approval queue. Read-only: review/approve/return stay on the existing quotations endpoints,
// so this widens what a branch head can SEE, never what they can DO.
router.get('/quotations', (req, res) => {
  const resolved = resolvePanelScope(req);
  if (resolved.error) return res.status(400).json({ error: resolved.error });
  const { state, scope } = resolved;
  const now = Date.now();

  const leadPred = predicateFromScope(scope, { table: 'leads', column: 'l' });
  const leadIds = db.prepare(`SELECT l.id FROM leads l${sqlWhere(leadPred)}`).all(...leadPred.params).map((l) => l.id);
  const inLeadIds = leadIds.length ? `IN (${leadIds.map(() => '?').join(',')})` : 'IN (NULL)';

  const rows = leadIds.length ? db.prepare(`
    SELECT q.id, q.lead_id, q.item, q.amount, q.status, q.approval_status, q.approval_reason,
           q.created_at, q.valid_till, q.created_by, l.name AS customer, l.city, l.branch, u.name AS sales_engineer
      FROM quotations q
      LEFT JOIN leads l ON l.id = q.lead_id
      LEFT JOIN users u ON u.id = q.created_by
     WHERE q.lead_id ${inLeadIds}
     ORDER BY q.created_at DESC
  `).all(...leadIds) : [];

  const open = rows.filter((q) => !['won', 'rejected', 'expired'].includes(q.status));
  const decorate = (q) => ({
    ...q,
    value: parseAmount(q.amount),
    value_approximate: amountIsApproximate(q.amount),
    pending_days: Math.max(0, Math.floor((now - q.created_at) / 86400000)),
  });

  res.json({
    state,
    totals: {
      total: rows.length,
      pending: open.length,
      pending_value: sumAmounts(open),
      pending_value_approximate: amountsApproximate(open),
      awaiting_approval: rows.filter((q) => q.approval_status === 'pending').length,
      won: rows.filter((q) => q.status === 'won').length,
    },
    quotations: rows.slice(0, 100).map(decorate),
    approvals: rows.filter((q) => q.approval_status === 'pending').map(decorate),
  });
});

// GET /api/state-panel/orders — branch order monitoring with stage, expected date and pending
// days, so a branch head sees what is delayed without opening each order.
router.get('/orders', (req, res) => {
  const resolved = resolvePanelScope(req);
  if (resolved.error) return res.status(400).json({ error: resolved.error });
  const { state, scope } = resolved;
  const now = Date.now();

  const leadPred = predicateFromScope(scope, { table: 'leads', column: 'l' });
  const leadIds = db.prepare(`SELECT l.id FROM leads l${sqlWhere(leadPred)}`).all(...leadPred.params).map((l) => l.id);
  const inLeadIds = leadIds.length ? `IN (${leadIds.map(() => '?').join(',')})` : 'IN (NULL)';

  const rows = leadIds.length ? db.prepare(`
    SELECT o.id, o.lead_id, o.item, o.amount, o.stage, o.payment_status, o.production_status,
           o.dispatch_status, o.installation_status, o.completion_status, o.technical_approval_status,
           o.order_date, o.agreed_delivery_date, o.payment_due_date, l.name AS customer, l.city,
           l.owner_id, u.name AS sales_owner
      FROM orders o
      LEFT JOIN leads l ON l.id = o.lead_id
      LEFT JOIN users u ON u.id = l.owner_id
     WHERE o.lead_id ${inLeadIds}
     ORDER BY o.order_date DESC
  `).all(...leadIds) : [];

  const decorate = (o) => {
    const expected = o.agreed_delivery_date || o.payment_due_date || null;
    const daysOverdue = expected && expected < now ? Math.floor((now - expected) / 86400000) : 0;
    return {
      ...o,
      value: parseAmount(o.amount),
      value_approximate: amountIsApproximate(o.amount),
      pending_days: Math.max(0, Math.floor((now - o.order_date) / 86400000)),
      expected_date: expected,
      days_overdue: daysOverdue,
      delayed: daysOverdue > 0 && o.completion_status !== 'completed',
    };
  };

  const decorated = rows.map(decorate);
  res.json({
    state,
    totals: {
      total: rows.length,
      in_progress: rows.filter((o) => o.stage !== 'Installed' && o.completion_status !== 'completed').length,
      delayed: decorated.filter((o) => o.delayed).length,
      awaiting_technical_approval: rows.filter((o) => o.technical_approval_status === 'pending').length,
      pending_payment: rows.filter((o) => o.payment_status === 'pending').length,
      order_value: sumAmounts(rows),
      order_value_approximate: amountsApproximate(rows),
    },
    orders: decorated.slice(0, 100),
  });
});

// -- Pre-Sales / Technical Progress (READ ONLY for management) ----------------
//
// Technical data is the sales engineer's pre-sales sizing. A branch head's legitimate need is to
// see WHERE each enquiry has got to, not to author it, so this endpoint deliberately exposes only
// progress metadata (stage, who updated it, when) and never the technical field values themselves.
// routes/leads.js enforces the matching write restriction.
router.get('/pre-sales', (req, res) => {
  const resolved = resolvePanelScope(req);
  if (resolved.error) return res.status(400).json({ error: resolved.error });
  const { state, scope } = resolved;

  const leadPred = predicateFromScope(scope, { table: 'leads', column: 'l' });
  const leadIds = db.prepare(`SELECT l.id FROM leads l${sqlWhere(leadPred)}`).all(...leadPred.params).map((l) => l.id);
  const inLeadIds = leadIds.length ? `IN (${leadIds.map(() => '?').join(',')})` : 'IN (NULL)';

  const rows = leadIds.length ? db.prepare(`
    SELECT t.lead_id, t.status, t.created_at, t.updated_at, t.updated_by,
           l.name AS customer, l.city, l.owner_id, u.name AS sales_engineer
      FROM technical_data t
      LEFT JOIN leads l ON l.id = t.lead_id
      LEFT JOIN users u ON u.id = COALESCE(t.updated_by, l.owner_id)
     WHERE t.lead_id ${inLeadIds}
     ORDER BY COALESCE(t.updated_at, t.created_at) DESC
  `).all(...leadIds) : [];

  // One row per enquiry: the most recent technical_data revision wins, so a draft that was later
  // completed does not appear as two separate pipeline stages.
  const latest = new Map();
  for (const r of rows) if (!latest.has(r.lead_id)) latest.set(r.lead_id, r);

  const stage = (r) => {
    if (r.status === 'completed') return { label: 'Complete', variant: 'success' };
    if (r.status === 'draft') return { label: 'Draft in progress', variant: 'warning' };
    return { label: r.status || 'Unknown', variant: 'neutral' };
  };

  const items = [...latest.values()].map((r) => {
    const s = stage(r);
    return {
      lead_id: r.lead_id,
      customer: r.customer,
      city: r.city,
      sales_engineer: r.sales_engineer,
      stage: s.label,
      stage_variant: s.variant,
      last_updated: r.updated_at || r.created_at,
      // Explicit so the UI can never imply the manager can edit this.
      read_only: true,
    };
  });

  res.json({
    state,
    totals: {
      total: items.length,
      complete: items.filter((i) => i.stage_variant === 'success').length,
      in_draft: items.filter((i) => i.stage_variant === 'warning').length,
    },
    items: items.slice(0, 100),
  });
});

// -- Team Activity & Follow-ups Due --------------------------------------------
//
// Branch-head oversight of what the team actually did. Scoped to the caller's branch, and the
// action rows are attributed to users inside that branch, so a lead's owner being null (an
// unassigned enquiry) does not make the row disappear or leak.
router.get('/activity', (req, res) => {
  const resolved = resolvePanelScope(req);
  if (resolved.error) return res.status(400).json({ error: resolved.error });
  const { state, scope } = resolved;
  const now = Date.now();
  const weekAgo = now - 7 * 86400000;

  const leadPred = predicateFromScope(scope, { table: 'leads', column: 'l' });
  const leadIds = db.prepare(`SELECT l.id FROM leads l${sqlWhere(leadPred)}`).all(...leadPred.params).map((l) => l.id);
  const inLeadIds = leadIds.length ? `IN (${leadIds.map(() => '?').join(',')})` : 'IN (NULL)';

  // lead_actions has no branch column, so it is scoped through the lead it belongs to.
  const actionRows = leadIds.length ? db.prepare(`
    SELECT a.id, a.lead_id, a.type, a.notes, a.created_at, a.user_id,
           l.name AS customer, u.name AS employee
      FROM lead_actions a
      LEFT JOIN leads l ON l.id = a.lead_id
      LEFT JOIN users u ON u.id = a.user_id
     WHERE a.lead_id ${inLeadIds} AND a.created_at >= ?
     ORDER BY a.created_at DESC
  `).all(...leadIds, weekAgo) : [];

  // Follow-ups: leads in scope whose scheduled callback has already passed. The follow-up moment
  // lives on the lead's callback_at (next_followup_at is on lead_actions, i.e. per logged action).
  const overdue = leadIds.length ? db.prepare(`
    SELECT l.id, l.name, l.status, l.callback_at
      FROM leads l
     WHERE l.id ${inLeadIds}
       AND l.status NOT IN ('won','lost')
       AND l.callback_at IS NOT NULL AND l.callback_at < ?
     ORDER BY l.callback_at ASC
  `).all(...leadIds, now) : [];

  res.json({
    state,
    totals: {
      actions_7d: actionRows.length,
      overdue_followups: overdue.length,
    },
    actions: actionRows.slice(0, 50).map((a) => ({
      id: a.id,
      lead_id: a.lead_id,
      customer: a.customer,
      employee: a.employee,
      action_type: a.type,
      notes: a.notes,
      created_at: a.created_at,
      days_ago: Math.max(0, Math.floor((now - a.created_at) / 86400000)),
    })),
    overdue: overdue.slice(0, 50).map((l) => ({
      lead_id: l.id,
      customer: l.name,
      status: l.status,
      due_at: l.callback_at,
      days_overdue: Math.max(0, Math.floor((now - l.callback_at) / 86400000)),
    })),
  });
});

// Helper: the in-scope lead id set, resolved once per request. Every endpoint below reaches
// non-branch tables (amc, notifications, reward_points, ...) through the lead it belongs to,
// because those tables carry no branch column. Keeping this in one function means a new endpoint
// cannot accidentally skip the scope resolution.
function scopedLeadIds(scope) {
  const pred = predicateFromScope(scope, { table: 'leads', column: 'l' });
  return db.prepare(`SELECT l.id FROM leads l${sqlWhere(pred)}`).all(...pred.params).map((l) => l.id);
}
const leadIdClause = (ids) => (ids.length ? `IN (${ids.map(() => '?').join(',')})` : 'IN (NULL)');

// -- Response Tracking ---------------------------------------------------------
// Whether the customer actually replied, and how long it took. This is a genuine management need
// (a quotation nobody opens is a lost order) and had no panel surface at all.
router.get('/response', (req, res) => {
  const resolved = resolvePanelScope(req);
  if (resolved.error) return res.status(400).json({ error: resolved.error });
  const { state, scope } = resolved;
  const leadIds = scopedLeadIds(scope);
  const now = Date.now();

  const rows = leadIds.length ? db.prepare(`
    SELECT q.id, q.lead_id, q.status, q.sent_via, q.created_at, q.valid_till,
           q.viewed_at, q.view_count, q.customer_response, q.customer_response_at,
           l.name AS customer, u.name AS sales_engineer
      FROM quotations q
      LEFT JOIN leads l ON l.id = q.lead_id
      LEFT JOIN users u ON u.id = q.created_by
     WHERE q.lead_id ${leadIdClause(leadIds)}
     ORDER BY q.created_at DESC
  `).all(...leadIds) : [];

  const open = rows.filter((q) => !['won', 'rejected', 'expired'].includes(q.status));
  const responded = open.filter((q) => !!q.customer_response);

  res.json({
    state,
    totals: {
      total_sent: rows.length,
      open: open.length,
      responded: responded.length,
      awaiting_response: open.length - responded.length,
      never_opened: open.filter((q) => !q.viewed_at).length,
      response_rate: open.length ? Math.round((responded.length / open.length) * 100) : 0,
      avg_response_hours: (() => {
        const times = responded
          .map((q) => (q.customer_response_at - q.created_at) / 3600000)
          .filter((n) => Number.isFinite(n) && n >= 0);
        if (!times.length) return null;
        return Math.round(times.reduce((a, b) => a + b, 0) / times.length);
      })(),
    },
    quotations: open.slice(0, 100).map((q) => ({
      id: q.id,
      lead_id: q.lead_id,
      customer: q.customer,
      sales_engineer: q.sales_engineer,
      status: q.status,
      sent_via: q.sent_via,
      sent_at: q.created_at,
      valid_till: q.valid_till,
      viewed_at: q.viewed_at,
      view_count: q.view_count || 0,
      customer_response: q.customer_response,
      customer_response_at: q.customer_response_at,
      // Honest signal: a quote that was never opened and has had no reply is the escalation case.
      needs_attention: !q.viewed_at && !q.customer_response,
    })),
  });
});

// -- Client Reminders ----------------------------------------------------------
// Reuses routes/reminders.js, which is already lead-scoped. This endpoint surfaces the same real
// data in the panel rather than reimplementing reminder logic.
router.get('/reminders', (req, res) => {
  const resolved = resolvePanelScope(req);
  if (resolved.error) return res.status(400).json({ error: resolved.error });
  const { state, scope } = resolved;
  const leadIds = scopedLeadIds(scope);
  const now = Date.now();

  const rows = leadIds.length ? db.prepare(`
    SELECT l.id, l.name, l.status, l.city, l.reminders_paused, l.opted_out, l.callback_at,
           u.name AS owner_name
      FROM leads l
      LEFT JOIN users u ON u.id = l.owner_id
     WHERE l.id ${leadIdClause(leadIds)}
       AND l.status NOT IN ('won','lost')
  `).all(...leadIds) : [];

  const eligible = rows.filter((l) => !l.opted_out);
  const paused = rows.filter((l) => l.reminders_paused);
  const optedOut = rows.filter((l) => l.opted_out);

  res.json({
    state,
    totals: {
      open_enquiries: rows.length,
      reminders_paused: paused.length,
      opted_out: optedOut.length,
      // Counted, not fabricated: these are the real rows the reminder service would act on.
      eligible_for_reminder: eligible.length,
      due_now: eligible.filter((l) => l.callback_at && l.callback_at <= now).length,
    },
    opted_out_leads: optedOut.slice(0, 50).map((l) => ({ lead_id: l.id, customer: l.name, city: l.city })),
  });
});

// -- AMC lifecycle -------------------------------------------------------------
router.get('/amc', (req, res) => {
  const resolved = resolvePanelScope(req);
  if (resolved.error) return res.status(400).json({ error: resolved.error });
  const { state, scope } = resolved;
  const leadIds = scopedLeadIds(scope);
  const now = Date.now();
  const in30 = now + 30 * 86400000;

  const rows = leadIds.length ? db.prepare(`
    SELECT a.*, l.name AS customer, l.city
      FROM amc a
      LEFT JOIN leads l ON l.id = a.lead_id
     WHERE a.lead_id ${leadIdClause(leadIds)}
     ORDER BY COALESCE(a.expiry_date, 0) ASC
  `).all(...leadIds) : [];

  const visitRows = leadIds.length ? db.prepare(
    `SELECT id, amc_id, lead_id, scheduled_date, status, owner_id, priority
       FROM service_visits WHERE lead_id ${leadIdClause(leadIds)}`
  ).all(...leadIds) : [];

  const byAmc = new Map();
  for (const v of visitRows) {
    if (!byAmc.has(v.amc_id)) byAmc.set(v.amc_id, []);
    byAmc.get(v.amc_id).push(v);
  }

  res.json({
    state,
    totals: {
      total: rows.length,
      active: rows.filter((a) => a.status === 'active').length,
      expiring_30d: rows.filter((a) => a.status === 'active' && a.expiry_date && a.expiry_date <= in30).length,
      expired: rows.filter((a) => a.expiry_date && a.expiry_date < now && a.status === 'active').length,
      pending_renewal_decision: rows.filter((a) => a.renewal_disposition === 'pending').length,
      visits_pending: visitRows.filter((v) => v.status !== 'completed').length,
      visits_overdue: visitRows.filter((v) => v.status !== 'completed' && v.scheduled_date < now).length,
    },
    contracts: rows.slice(0, 100).map((a) => {
      const visits = byAmc.get(a.id) || [];
      return {
        ...a,
        days_to_expiry: a.expiry_date ? Math.ceil((a.expiry_date - now) / 86400000) : null,
        visits_total: visits.length,
        visits_pending: visits.filter((v) => v.status !== 'completed').length,
        visits_overdue: visits.filter((v) => v.status !== 'completed' && v.scheduled_date < now).length,
      };
    }),
  });
});

// -- Post-order technical approval ---------------------------------------------
// orders.technical_approval_status is a real, currently-'pending' field. A branch head reviews
// it; Production/accounts-facing finance operations are untouched.
router.get('/technical-approvals', (req, res) => {
  const resolved = resolvePanelScope(req);
  if (resolved.error) return res.status(400).json({ error: resolved.error });
  const { state, scope } = resolved;
  const leadIds = scopedLeadIds(scope);
  const now = Date.now();

  const rows = leadIds.length ? db.prepare(`
    SELECT o.id, o.lead_id, o.item, o.amount, o.stage, o.order_date,
           o.technical_approval_status, o.technical_approved_at, o.technical_approved_by,
           l.name AS customer, l.city
      FROM orders o
      LEFT JOIN leads l ON l.id = o.lead_id
     WHERE o.lead_id ${leadIdClause(leadIds)}
       AND o.technical_approval_status IS NOT NULL
     ORDER BY o.order_date DESC
  `).all(...leadIds) : [];

  const pending = rows.filter((o) => o.technical_approval_status === 'pending');
  res.json({
    state,
    totals: {
      total: rows.length,
      pending: pending.length,
      approved: rows.filter((o) => o.technical_approval_status === 'approved').length,
      rejected: rows.filter((o) => o.technical_approval_status === 'rejected').length,
      oldest_pending_days: pending.length
        ? Math.max(...pending.map((o) => Math.floor((now - o.order_date) / 86400000)))
        : 0,
    },
    orders: rows.slice(0, 100).map((o) => ({
      ...o,
      value: parseAmount(o.amount),
      value_approximate: amountIsApproximate(o.amount),
      waiting_days: o.technical_approval_status === 'pending'
        ? Math.max(0, Math.floor((now - o.order_date) / 86400000))
        : null,
    })),
  });
});

// -- Branch-scoped notifications -----------------------------------------------
// routes/notifications.js intentionally gives a supervisor only rows addressed to them plus
// unaddressed ones. A branch head additionally needs to see the notifications raised FOR their
// team, so this endpoint resolves scope from the caller's branch and their team membership.
router.get('/notifications', (req, res) => {
  const resolved = resolvePanelScope(req);
  if (resolved.error) return res.status(400).json({ error: resolved.error });
  const { state, scope } = resolved;
  const now = Date.now();

  // The team = users in the caller's own scope, via the same helper the roster uses.
  const teamPred = userPredicateFromScope(scope);
  const teamIds = teamPred.sql
    ? db.prepare(`SELECT u.id FROM users u WHERE ${teamPred.sql}`).all(...teamPred.params).map((u) => u.id)
    : db.prepare('SELECT u.id FROM users u').all().map((u) => u.id);
  const inTeam = teamIds.length ? `IN (${teamIds.map(() => '?').join(',')})` : 'IN (NULL)';

  // Notifications addressed to the branch head, to their team, or unaddressed (system/broadcast).
  // `sent_at` is the notification's timestamp column -- there is no created_at on this table.
  const rows = db.prepare(`
    SELECT n.id, n.type, n.entity_type, n.entity_id, n.day_offset, n.title, n.message, n.status,
           n.user_id, n.lead_id, n.due_at, n.sent_at, n.read_at,
           u.name AS recipient_name
      FROM notifications n
      LEFT JOIN users u ON u.id = n.user_id
     WHERE n.user_id ${inTeam} OR n.user_id IS NULL
     ORDER BY COALESCE(n.due_at, n.sent_at) DESC
     LIMIT 250
  `).all(...teamIds);

  // A notification whose lead was deleted is a dangling reference and must not be shown. Mirrors
  // the guard in routes/notifications.js so the panel and the notifications screen agree.
  const visibleRows = rows.filter((n) => {
    if (!n.lead_id) return true;
    return !!db.prepare('SELECT id FROM leads WHERE id = ?').get(n.lead_id);
  });

  const leadIds = scopedLeadIds(scope);

  // Categorization helper for rich workspace filtering
  function categorize(n) {
    const t = (n.type || '').toLowerCase();
    const e = (n.entity_type || '').toLowerCase();
    const title = (n.title || '').toLowerCase();
    const msg = (n.message || '').toLowerCase();

    if (t.includes('sla') || title.includes('sla') || msg.includes('sla')) return 'sla';
    if (title.includes('escalat') || title.includes('urgent') || msg.includes('breach') || msg.includes('critical')) return 'critical';
    if (e === 'service_visit' || e === 'service_complaint' || t.startsWith('service_')) return 'service';
    if (t.includes('approval') || e === 'order_approval' || title.includes('approval')) return 'approval';
    if (e === 'amc' || t.startsWith('amc_')) return 'amc';
    if (t.includes('attendance') || title.includes('attendance')) return 'attendance';
    if (e === 'lead' || e === 'lead_action' || t.startsWith('new_enquiry') || t.startsWith('lead_') || t.includes('followup')) return 'lead';
    return 'general';
  }

  function severityOf(n, cat) {
    if (cat === 'critical' || cat === 'sla') return 'critical';
    if (n.due_at && n.due_at < now) return 'high';
    const title = (n.title || '').toLowerCase();
    if (title.includes('urgent') || title.includes('high')) return 'high';
    return 'normal';
  }

  const enhanced = visibleRows.map((n) => {
    const cat = categorize(n);
    const sev = severityOf(n, cat);
    const isUnread = !n.read_at && n.status !== 'read';
    return {
      ...n,
      category: cat,
      severity: sev,
      is_unread: isUnread,
      is_system: n.user_id == null,
      is_mine: n.user_id === req.user.id,
      age_days: Math.max(0, Math.floor((now - (n.sent_at || now)) / 86400000)),
    };
  });

  res.json({
    state,
    totals: {
      total: visibleRows.length,
      open: visibleRows.filter((n) => n.status === 'open' || !n.status).length,
      overdue: visibleRows.filter((n) => n.due_at && n.due_at < now).length,
      unaddressed: visibleRows.filter((n) => n.user_id == null).length,
      unread: enhanced.filter((n) => n.is_unread).length,
      critical: enhanced.filter((n) => n.category === 'critical' || n.severity === 'critical').length,
      sla: enhanced.filter((n) => n.category === 'sla').length,
      lead: enhanced.filter((n) => n.category === 'lead').length,
      service: enhanced.filter((n) => n.category === 'service').length,
      approval: enhanced.filter((n) => n.category === 'approval').length,
      amc: enhanced.filter((n) => n.category === 'amc').length,
      attendance: enhanced.filter((n) => n.category === 'attendance').length,
    },
    notifications: enhanced,
    team_size: teamIds.length,
    scoped_leads: leadIds.length,
  });
});

// POST /api/state-panel/notifications/mark-all-read — marks all visible branch notifications read
router.post('/notifications/mark-all-read', (req, res) => {
  const resolved = resolvePanelScope(req);
  if (resolved.error) return res.status(400).json({ error: resolved.error });
  const { scope } = resolved;
  const now = Date.now();

  const teamPred = userPredicateFromScope(scope);
  const teamIds = teamPred.sql
    ? db.prepare(`SELECT u.id FROM users u WHERE ${teamPred.sql}`).all(...teamPred.params).map((u) => u.id)
    : db.prepare('SELECT u.id FROM users u').all().map((u) => u.id);
  const inTeam = teamIds.length ? `IN (${teamIds.map(() => '?').join(',')})` : 'IN (NULL)';

  const result = db.prepare(`
    UPDATE notifications
       SET status = 'read', read_at = COALESCE(read_at, ?)
     WHERE (user_id ${inTeam} OR user_id IS NULL)
       AND (status != 'read' OR read_at IS NULL)
  `).run(now, ...teamIds);

  res.json({ success: true, updated: result.changes });
});

// -- Attendance exceptions & trend ---------------------------------------------
// attendance has no branch column, so it is scoped through users. Read-only: approving or editing
// attendance records is an HR action outside the current permission model.
router.get('/attendance', (req, res) => {
  const resolved = resolvePanelScope(req);
  if (resolved.error) return res.status(400).json({ error: resolved.error });
  const { state, scope } = resolved;
  const now = Date.now();
  const today = new Date(now).toISOString().slice(0, 10);
  const weekAgo = now - 7 * 86400000;

  const userPred = userPredicateFromScope(scope);
  const inScope = userPred.sql ? ` AND ${userPred.sql}` : '';
  const params = userPred.sql ? userPred.params : [];

  const todayRows = db.prepare(`
    SELECT a.user_id, a.work_date, a.check_in_at, a.check_out_at, a.status, a.breaks,
           u.name, u.tier
      FROM attendance a
      LEFT JOIN users u ON u.id = a.user_id
     WHERE a.work_date = ? AND u.is_active = 1${inScope}
  `).all(today, ...params);

  const weekRows = db.prepare(`
    SELECT a.user_id, a.status
      FROM attendance a
      LEFT JOIN users u ON u.id = a.user_id
     WHERE a.work_date >= ? AND u.is_active = 1${inScope}
  `).all(new Date(weekAgo).toISOString().slice(0, 10), ...params);

  // Only real exceptions are reported; nothing is inferred for a day with no record.
  const lateThreshold = 15 * 60 * 1000;   // 9:15 local start, same basis as the HRMS view
  const startOfDay = new Date(today + 'T00:00:00').getTime();

  const teamPred = userPredicateFromScope(scope);
  const teamCount = teamPred.sql
    ? db.prepare(`SELECT COUNT(*) c FROM users u WHERE u.is_active = 1 AND ${teamPred.sql}`).get(...teamPred.params).c
    : db.prepare('SELECT COUNT(*) c FROM users u WHERE u.is_active = 1').get().c;

  res.json({
    state,
    totals: {
      team_size: teamCount,
      present_today: todayRows.filter((r) => r.check_in_at).length,
      absent_today: Math.max(0, teamCount - todayRows.length),
      late_today: todayRows.filter((r) => r.check_in_at && (r.check_in_at - startOfDay) > lateThreshold).length,
      on_break: todayRows.filter((r) => r.status === 'On Break').length,
      week_records: weekRows.length,
      week_present: weekRows.filter((r) => r.check_in_at || r.status === 'Present').length,
    },
    today: todayRows.map((r) => ({
      user_id: r.user_id,
      name: r.name,
      tier: r.tier,
      check_in_at: r.check_in_at,
      check_out_at: r.check_out_at,
      status: r.status,
      late_minutes: r.check_in_at && (r.check_in_at - startOfDay) > lateThreshold
        ? Math.round((r.check_in_at - startOfDay - lateThreshold) / 60000) : 0,
    })),
  });
});

// -- Outcomes / won-lost analysis ----------------------------------------------
router.get('/outcomes', (req, res) => {
  const resolved = resolvePanelScope(req);
  if (resolved.error) return res.status(400).json({ error: resolved.error });
  const { state, scope } = resolved;
  const leadIds = scopedLeadIds(scope);

  const leads = leadIds.length ? db.prepare(
    `SELECT id, name, status, city, created_at FROM leads WHERE id ${leadIdClause(leadIds)}`
  ).all(...leadIds) : [];

  const lossRows = leadIds.length ? db.prepare(`
    SELECT q.id, q.lead_id, q.loss_reason, q.competitor_name, q.loss_notes, q.counter_offer_amount,
           l.name AS customer
      FROM quotations q
      LEFT JOIN leads l ON l.id = q.lead_id
     WHERE q.lead_id ${leadIdClause(leadIds)} AND q.status = 'lost'
  `).all(...leadIds) : [];

  const won = leads.filter((l) => l.status === 'won');
  const lost = leads.filter((l) => l.status === 'lost');
  const open = leads.filter((l) => !['won', 'lost'].includes(l.status));

  // Loss reasons are free text, so they are grouped as written -- no normalisation, because
  // guessing that "too costly" and "price" are the same reason would invent a taxonomy.
  const reasonCounts = new Map();
  for (const q of lossRows) {
    const key = (q.loss_reason || 'Not recorded').trim() || 'Not recorded';
    reasonCounts.set(key, (reasonCounts.get(key) || 0) + 1);
  }

  res.json({
    state,
    totals: {
      total_enquiries: leads.length,
      won: won.length,
      lost: lost.length,
      open: open.length,
      win_rate: (won.length + lost.length) ? Math.round((won.length / (won.length + lost.length)) * 100) : 0,
    },
    status_breakdown: [...new Set(leads.map((l) => l.status || 'new'))].map((s) => ({
      status: s,
      count: leads.filter((l) => (l.status || 'new') === s).length,
    })).sort((a, b) => b.count - a.count),
    loss_reasons: [...reasonCounts.entries()]
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count),
    lost: lost.slice(0, 50).map((l) => {
      const q = lossRows.find((x) => x.lead_id === l.id);
      return { lead_id: l.id, customer: l.name, city: l.city, loss_reason: q?.loss_reason || null, competitor: q?.competitor_name || null };
    }),
  });
});

// -- Enquiry source & capture monitoring ---------------------------------------
router.get('/sources', (req, res) => {
  const resolved = resolvePanelScope(req);
  if (resolved.error) return res.status(400).json({ error: resolved.error });
  const { state, scope } = resolved;
  const leadIds = scopedLeadIds(scope);
  const now = Date.now();
  const last30 = now - 30 * 86400000;

  const leads = leadIds.length ? db.prepare(
    `SELECT id, source, source_detail, created_at, is_export, status FROM leads WHERE id ${leadIdClause(leadIds)}`
  ).all(...leadIds) : [];

  const in30 = leads.filter((l) => l.created_at >= last30);
  const bySource = new Map();
  for (const l of in30) {
    const key = (l.source || 'Not recorded').trim() || 'Not recorded';
    const e = bySource.get(key) || { source: key, count: 0, won: 0 };
    e.count++;
    if (l.status === 'won') e.won++;
    bySource.set(key, e);
  }

  res.json({
    state,
    totals: {
      total_enquiries: leads.length,
      last_30d: in30.length,
      export_leads: leads.filter((l) => Number(l.is_export) === 1).length,
      no_source_recorded: leads.filter((l) => !l.source).length,
      sources_30d: bySource.size,
    },
    sources: [...bySource.values()]
      .map((e) => ({ ...e, conversion: e.count ? Math.round((e.won / e.count) * 100) : 0 }))
      .sort((a, b) => b.count - a.count),
  });
});

// -- Quotation communication tracking ------------------------------------------
router.get('/communication', (req, res) => {
  const resolved = resolvePanelScope(req);
  if (resolved.error) return res.status(400).json({ error: resolved.error });
  const { state, scope } = resolved;
  const leadIds = scopedLeadIds(scope);
  const now = Date.now();

  const rows = leadIds.length ? db.prepare(`
    SELECT q.id, q.sent_via, q.status, q.created_at, q.viewed_at, q.view_count,
           q.customer_response, q.customer_response_at, l.name AS customer
      FROM quotations q
      LEFT JOIN leads l ON l.id = q.lead_id
     WHERE q.lead_id ${leadIdClause(leadIds)}
  `).all(...leadIds) : [];

  const byChannel = new Map();
  for (const q of rows) {
    const key = (q.sent_via || 'Not recorded').trim() || 'Not recorded';
    const e = byChannel.get(key) || { channel: key, sent: 0, opened: 0, replied: 0 };
    e.sent++;
    if (q.viewed_at) e.opened++;
    if (q.customer_response) e.replied++;
    byChannel.set(key, e);
  }

  res.json({
    state,
    totals: {
      total_quotations: rows.length,
      opened: rows.filter((q) => q.viewed_at).length,
      replied: rows.filter((q) => q.customer_response).length,
      open_rate: rows.length ? Math.round((rows.filter((q) => q.viewed_at).length / rows.length) * 100) : 0,
    },
    channels: [...byChannel.values()].map((e) => ({
      ...e,
      open_rate: e.sent ? Math.round((e.opened / e.sent) * 100) : 0,
      reply_rate: e.sent ? Math.round((e.replied / e.sent) * 100) : 0,
    })).sort((a, b) => b.sent - a.sent),
  });
});

// -- Branch-scoped rewards / team performance ----------------------------------
// A team view of the real reward_points, scoped to the caller's branch. This is the management
// view; the per-user /me and redemption endpoints stay exactly as they were.
router.get('/rewards', (req, res) => {
  const resolved = resolvePanelScope(req);
  if (resolved.error) return res.status(400).json({ error: resolved.error });
  const { state, scope } = resolved;
  const now = Date.now();
  const monthAgo = now - 30 * 24 * 60 * 60 * 1000;

  const teamPred = userPredicateFromScope(scope);
  const teamIds = teamPred.sql
    ? db.prepare(`SELECT u.id FROM users u WHERE u.is_active = 1 AND ${teamPred.sql}`).all(...teamPred.params).map((u) => u.id)
    : db.prepare('SELECT u.id FROM users u WHERE u.is_active = 1').all().map((u) => u.id);
  const inTeam = teamIds.length ? `IN (${teamIds.map(() => '?').join(',')})` : 'IN (NULL)';

  const byUser = teamIds.length ? db.prepare(`
    SELECT u.id, u.name, u.tier, u.availability_status,
           COALESCE(SUM(r.points), 0) AS total_points,
           COALESCE(SUM(CASE WHEN r.created_at >= ? THEN r.points ELSE 0 END), 0) AS month_points
      FROM users u
      LEFT JOIN reward_points r ON r.user_id = u.id
     WHERE u.id ${inTeam}
     GROUP BY u.id
     ORDER BY total_points DESC, u.name ASC
  `).all(monthAgo, ...teamIds) : [];

  const byReason = teamIds.length ? db.prepare(`
    SELECT r.reason, COALESCE(SUM(r.points),0) AS points, COUNT(*) AS n
      FROM reward_points r
     WHERE r.user_id ${inTeam}
     GROUP BY r.reason
     ORDER BY points DESC
  `).all(...teamIds) : [];

  res.json({
    state,
    totals: {
      team_size: teamIds.length,
      team_points: byUser.reduce((s, u) => s + u.total_points, 0),
      month_points: byUser.reduce((s, u) => s + u.month_points, 0),
      top_performer: byUser.length ? byUser[0].name : null,
    },
    team: byUser,
    by_reason: byReason,
  });
});

// -- Auto-escalation visibility ------------------------------------------------
// Read-only status of escalation signals. Deliberately NOT a rule-management system: a branch head
// sees WHAT has escalated and WHY, which is oversight, not global escalation configuration.
router.get('/escalations', (req, res) => {
  const resolved = resolvePanelScope(req);
  if (resolved.error) return res.status(400).json({ error: resolved.error });
  const { state, scope } = resolved;
  const leadIds = scopedLeadIds(scope);
  const now = Date.now();
  const inIds = leadIdClause(leadIds);

  // Complaint escalations (escalation_count is the cumulative signal; sla_breached_at is cleared
  // on reassignment so it cannot be used as a history).
  const complaints = leadIds.length ? db.prepare(`
    SELECT c.id, c.name AS customer, c.city, c.priority, c.status, c.escalation_count,
           c.sla_due_at, c.assignment_failure_reason, c.branch
      FROM service_complaints c
     WHERE c.lead_id ${inIds} OR c.branch IN (${(scope.branches || []).map(() => '?').join(',') || "''"})
  `).all(...leadIds, ...(scope.branches || []).map((b) => b.branch_name)) : [];

  // Lead SLA escalation.
  const leadAlerts = leadIds.length ? db.prepare(`
    SELECT l.id, l.name AS customer, l.city, l.sla_deadline, l.sla_breached, l.sla_escalated
      FROM leads l
     WHERE l.id ${inIds} AND (l.sla_breached = 1 OR l.sla_escalated = 1 OR (l.sla_deadline IS NOT NULL AND l.sla_deadline < ? AND COALESCE(l.disposition, '') <> 'wrong_number'))
  `).all(...leadIds, now) : [];

  // Order technical approvals that have been waiting (covered in detail by /technical-approvals).
  const orderWaits = leadIds.length ? db.prepare(`
    SELECT o.id, o.item, o.order_date, l.name AS customer
      FROM orders o
      LEFT JOIN leads l ON l.id = o.lead_id
     WHERE o.lead_id ${inIds} AND o.technical_approval_status = 'pending'
  `).all(...leadIds) : [];

  const escalatedComplaints = complaints.filter((c) => (c.escalation_count || 0) > 0);

  res.json({
    state,
    totals: {
      escalated_complaints: escalatedComplaints.length,
      unassigned_complaints: complaints.filter((c) => !c.owner_id).length,
      assignment_failures: complaints.filter((c) => !!c.assignment_failure_reason).length,
      sla_breached_leads: leadAlerts.filter((l) => l.sla_breached).length,
      sla_escalated_leads: leadAlerts.filter((l) => l.sla_escalated).length,
      orders_awaiting_technical: orderWaits.length,
    },
    complaints: escalatedComplaints.slice(0, 50).map((c) => ({
      ...c,
      days_overdue: c.sla_due_at && c.sla_due_at < now ? Math.floor((now - c.sla_due_at) / 86400000) : 0,
    })),
    assignment_failures: complaints.filter((c) => !!c.assignment_failure_reason).slice(0, 50).map((c) => ({
      id: c.id, customer: c.customer, city: c.city, reason: c.assignment_failure_reason,
    })),
    leads: leadAlerts.slice(0, 50).map((l) => ({
      ...l,
      days_overdue: l.sla_deadline && l.sla_deadline < now ? Math.floor((now - l.sla_deadline) / 86400000) : 0,
    })),
  });
});

// State Head ownership actions: list state colleagues/enquiries and audit each reasoned transfer.
const stateHeadReassignment = require('../services/state-head-reassignment');
const stateHeadAction = [requireTier('state_head', 'super_admin'), requireModulePermission('lead_assignment', ['E', 'A'])];
router.get('/assignment-candidates', ...stateHeadAction, (req, res) => {
  const result = stateHeadReassignment.getCandidates(req.user, req.query.state);
  return res.status(result.status).json(result.body);
});
router.get('/manageable-enquiries', ...stateHeadAction, (req, res) => {
  const result = stateHeadReassignment.getManageableEnquiries(req.user, req.query.state);
  return res.status(result.status).json(result.body);
});
router.post('/reassign', ...stateHeadAction, (req, res) => {
  const result = stateHeadReassignment.reassign(req.user, req.query.state, req.body?.lead_id, req.body?.owner_id, req.body?.reason);
  return res.status(result.status).json(result.body);
});
router.post('/reassign-bulk', ...stateHeadAction, (req, res) => {
  const result = stateHeadReassignment.reassign(req.user, req.query.state, req.body?.lead_ids, req.body?.owner_id, req.body?.reason);
  return res.status(result.status).json(result.body);
});

// State Head call oversight is read-only and limited to calls anchored to their own state.
router.get('/call-activity', requireTier('state_head'), requireModulePermission('calls_whatsapp_followups', 'V'), (req, res) => {
  const state = canonicalState(req.user.state);
  if (!state) return res.status(403).json({ error: 'No state is assigned to this account' });
  const calls = db.prepare(`
    SELECT c.id, c.status, c.disposition, c.started_at, c.duration_seconds,
      u.name AS staff_name, l.name AS lead_name, l.company AS lead_company
    FROM telephony_calls c
    LEFT JOIN users u ON u.id = c.salesperson_id
    LEFT JOIN leads l ON l.id = c.lead_id
    WHERE lower(trim(COALESCE(l.state, u.state, ''))) = lower(trim(?))
    ORDER BY c.created_at DESC LIMIT 25
  `).all(state);
  return res.json({ state, calls });
});

module.exports = router;
module.exports.STATE_PANEL_TIERS = STATE_PANEL_TIERS;
