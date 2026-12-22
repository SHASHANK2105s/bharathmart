const express = require('express');
const db = require('../db');
const { requireAuth, requireTier } = require('../middleware/auth');
const { getPointValue, getIncentiveRules, incentiveAmountsHidden } = require('./settings');
const { REWARDS_POINT_CONFIG, ACHIEVEMENT_CATALOG, KUDOS_POINTS } = require('../config/points');
const { audit } = require('./audit-log');
// Branch/city scoping for the leaderboard (see the route comment for why this is scoped).
const { resolveBranchScope, userPredicateFromScope } = require('./branch-scope');

const router = express.Router();
router.use(requireAuth);

const MANAGEMENT_TIERS = ['super_admin', 'state_head', 'branch_head', 'sales_manager'];

// Tiers that are allowed to see rupee incentive figures even while rates are still 0. Staff
// (sales engineers, service engineers, support) never see an amount, because an amount they
// cannot claim is just a rumour with a number attached.
const INCENTIVE_AMOUNT_TIERS = new Set(['super_admin', 'state_head', 'branch_head', 'sales_manager']);

function canSeeIncentiveAmounts(user) {
  if (!user) return false;
  if (user.role === 'admin' || user.tier === 'super_admin') return true;
  if (incentiveAmountsHidden()) return INCENTIVE_AMOUNT_TIERS.has(user.tier);
  return true;
}

/**
 * Normalizes month string to 'YYYY-MM' and returns Asia/Kolkata business-month boundaries.
 */
function getMonthBounds(monthStr) {
  let year, month;
  if (monthStr && /^\d{4}-\d{2}$/.test(monthStr)) {
    [year, month] = monthStr.split('-').map(Number);
  } else {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit'
    }).formatToParts(new Date());
    year = Number(parts.find(part => part.type === 'year')?.value);
    month = Number(parts.find(part => part.type === 'month')?.value);
  }
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new Error('Invalid business month; expected YYYY-MM.');
  }
  const nextMonth = new Date(Date.UTC(year, month, 1));
  const nextYear = nextMonth.getUTCFullYear();
  const nextMonthNumber = nextMonth.getUTCMonth() + 1;
  const start = Date.parse(`${year}-${String(month).padStart(2, '0')}-01T00:00:00+05:30`);
  const end = Date.parse(`${nextYear}-${String(nextMonthNumber).padStart(2, '0')}-01T00:00:00+05:30`);
  const normalizedMonth = `${year}-${String(month).padStart(2, '0')}`;
  return { start, end, month: normalizedMonth };
}

/**
 * Calculates current progress for a user against their monthly targets
 */
function calculateTargetProgress(userId, monthStr) {
  const { start, end, month } = getMonthBounds(monthStr);

  // 1. Get targets for user and month (or default 0)
  const target = db.prepare('SELECT * FROM user_targets WHERE user_id = ? AND month = ?').get(userId, month) || {
    target_won_deals: 0,
    target_calls: 0,
    target_service_sla: 0,
  };

  // 2. Won deals in month:
  const wonLeadsRow = db.prepare(`
    SELECT count(*) as c FROM leads 
    WHERE owner_id = ? AND status = 'won' 
      AND ((disposition_updated_at >= ? AND disposition_updated_at < ?) 
           OR (disposition_updated_at IS NULL AND created_at >= ? AND created_at < ?))
  `).get(userId, start, end, start, end);
  const wonPointsRow = db.prepare(`
    SELECT count(*) as c FROM reward_points 
    WHERE user_id = ? AND reason = 'lead_won' AND created_at >= ? AND created_at < ?
  `).get(userId, start, end);
  const actualWonDeals = Math.max(wonLeadsRow ? wonLeadsRow.c : 0, wonPointsRow ? wonPointsRow.c : 0);

  // 3. Calls in month (telephony + manual call actions):
  const teleCallsRow = db.prepare(`
    SELECT count(*) as c FROM telephony_calls 
    WHERE salesperson_id = ? AND created_at >= ? AND created_at < ?
  `).get(userId, start, end);
  const actionCallsRow = db.prepare(`
    SELECT count(*) as c FROM lead_actions 
    WHERE user_id = ? AND type = 'call' AND created_at >= ? AND created_at < ?
  `).get(userId, start, end);
  const actualCalls = (teleCallsRow ? teleCallsRow.c : 0) + (actionCallsRow ? actionCallsRow.c : 0);

  // 4. Service SLA met in month (resolved complaints on-time + completed visits):
  const compSlaRow = db.prepare(`
    SELECT count(*) as c FROM service_complaints 
    WHERE owner_id = ? AND status IN ('resolved', 'closed') 
      AND resolved_at >= ? AND resolved_at < ? 
      AND (sla_breached_at IS NULL OR resolved_at <= sla_due_at)
  `).get(userId, start, end);
  const visitSlaRow = db.prepare(`
    SELECT count(*) as c FROM service_visits 
    WHERE owner_id = ? AND status = 'completed' 
      AND check_out_at >= ? AND check_out_at < ?
  `).get(userId, start, end);
  const servicePointsRow = db.prepare(`
    SELECT count(*) as c FROM reward_points 
    WHERE user_id = ? AND reason = 'service_completed' AND created_at >= ? AND created_at < ?
  `).get(userId, start, end);
  const actualServiceSla = Math.max((compSlaRow ? compSlaRow.c : 0) + (visitSlaRow ? visitSlaRow.c : 0), servicePointsRow ? servicePointsRow.c : 0);

  // 5. Percentages & Status
  const wonDealsPct = target.target_won_deals > 0 ? Math.min(100, Math.round((actualWonDeals / target.target_won_deals) * 100)) : (actualWonDeals > 0 ? 100 : 0);
  const callsPct = target.target_calls > 0 ? Math.min(100, Math.round((actualCalls / target.target_calls) * 100)) : (actualCalls > 0 ? 100 : 0);
  const serviceSlaPct = target.target_service_sla > 0 ? Math.min(100, Math.round((actualServiceSla / target.target_service_sla) * 100)) : (actualServiceSla > 0 ? 100 : 0);

  const hasAnyTarget = Boolean(target.target_won_deals > 0 || target.target_calls > 0 || target.target_service_sla > 0);
  const isTargetMet = hasAnyTarget &&
    (target.target_won_deals === 0 || actualWonDeals >= target.target_won_deals) &&
    (target.target_calls === 0 || actualCalls >= target.target_calls) &&
    (target.target_service_sla === 0 || actualServiceSla >= target.target_service_sla);

  return {
    month,
    target_won_deals: target.target_won_deals,
    actual_won_deals: actualWonDeals,
    won_deals_pct: wonDealsPct,

    target_calls: target.target_calls,
    actual_calls: actualCalls,
    calls_pct: callsPct,

    target_service_sla: target.target_service_sla,
    actual_service_sla: actualServiceSla,
    service_sla_pct: serviceSlaPct,

    has_targets: hasAnyTarget,
    is_target_met: isTargetMet,
    target_id: target.id || null,
    updated_at: target.updated_at || null,
  };
}

/**
 * Automatically evaluates and awards eligible achievements for a user.
 *
 * Badge definitions and their point values come from the one named config (config/points.js), so
 * this function has no hard-coded numbers in it.
 */
function evaluateAndAwardAchievements(userId, monthStr) {
  if (!userId) return [];
  const { month } = getMonthBounds(monthStr);
  const progress = calculateTargetProgress(userId, month);

  // Check lifetime won deals
  const totalWonLeads = db.prepare("SELECT count(*) as c FROM leads WHERE owner_id = ? AND status = 'won'").get(userId).c;
  const totalWonPoints = db.prepare("SELECT count(*) as c FROM reward_points WHERE user_id = ? AND reason = 'lead_won'").get(userId).c;
  const totalWon = Math.max(totalWonLeads, totalWonPoints);

  // Check positive ratings count
  const positiveFeedbackCount = db.prepare("SELECT count(*) as c FROM reward_points WHERE user_id = ? AND reason = 'positive_feedback'").get(userId).c;

  const newlyAwarded = [];

  const conditions = {
    first_deal: totalWon >= 1,
    target_hit: progress.is_target_met,
    century_caller: progress.actual_calls >= 100,
    five_star_master: positiveFeedbackCount >= 3,
  };

  for (const badge of ACHIEVEMENT_CATALOG) {
    if (!conditions[badge.badge_key]) continue;

    const monthTag = badge.monthly ? month : null;
    const existing = db.prepare(`
      SELECT id FROM user_achievements
      WHERE user_id = ? AND badge_key = ? ${monthTag ? 'AND month = ?' : ''}
    `).get(...(monthTag ? [userId, badge.badge_key, monthTag] : [userId, badge.badge_key]));

    if (!existing) {
      const now = Date.now();
      const description = badge.badge_key === 'target_hit'
        ? `Achieved 100% of monthly targets for ${month}!`
        : badge.description;
      const res = db.prepare(`
        INSERT INTO user_achievements (user_id, badge_key, title, description, points_awarded, awarded_at, month)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(userId, badge.badge_key, badge.title, description, badge.points, now, monthTag);

      // Add points via awardPoints (suppress recursion by checking reason)
      awardPoints(userId, badge.points, `achievement_${badge.badge_key}`, 'achievement', String(res.lastInsertRowid));

      // Internal notification
      try {
        db.prepare(`
          INSERT INTO notifications (type, entity_type, entity_id, day_offset, user_id, title, message, status, sent_at)
          VALUES ('reward', 'achievement', ?, 0, ?, ?, ?, 'sent', ?)
        `).run(
          String(res.lastInsertRowid),
          userId,
          `🏆 Achievement Unlocked: ${badge.title}`,
          `${description} (+${badge.points} pts awarded)`,
          now
        );
      } catch (_) {}

      newlyAwarded.push({
        badge_key: badge.badge_key,
        title: badge.title,
        description,
        points: badge.points,
        month: monthTag,
      });
    }
  }

  return newlyAwarded;
}

/**
 * Calculates and synchronizes the accrued incentive balance (tracking only).
 *
 * All money rates come from Settings (`incentive_rules`) and DEFAULT TO 0, so out of the box
 * nothing accrues: estimated_incentive_inr is 0 until management sets a per-deal rate, a
 * per-point rate, or a target bonus and flips the master switch on.
 */
function calculateIncentives(userId, monthStr) {
  const { start, end, month } = getMonthBounds(monthStr);
  const progress = calculateTargetProgress(userId, month);
  const rules = getIncentiveRules();

  // Total points earned this month
  const pointsRow = db.prepare(`
    SELECT COALESCE(SUM(points), 0) as total FROM reward_points
    WHERE user_id = ? AND created_at >= ? AND created_at < ?
  `).get(userId, start, end);
  const pointsEarned = pointsRow ? pointsRow.total : 0;

  // Deals won this month (drives the per-won-deal bonus).
  const wonDealsRow = db.prepare(`
    SELECT count(*) as c FROM leads
    WHERE owner_id = ? AND status = 'won'
      AND ((disposition_updated_at >= ? AND disposition_updated_at < ?)
           OR (disposition_updated_at IS NULL AND created_at >= ? AND created_at < ?))
  `).get(userId, start, end, start, end);
  const dealsWon = wonDealsRow ? wonDealsRow.c : 0;

  // Nothing accrues unless management has both switched the scheme on and set a rate.
  const accrues = rules.enabled;
  const perPointAmount = accrues ? pointsEarned * rules.per_point : 0;
  const perDealAmount = accrues ? dealsWon * rules.per_won_deal : 0;
  const targetBonus = (accrues && progress.is_target_met) ? rules.target_bonus : 0;
  const estimatedIncentive = perPointAmount + perDealAmount + targetBonus;

  let tierName = 'Bronze';
  if (pointsEarned >= 150) tierName = 'Platinum';
  else if (pointsEarned >= 75) tierName = 'Gold';
  else if (pointsEarned >= 25) tierName = 'Silver';

  const now = Date.now();
  const notes = accrues
    ? 'Tracking only — redemption window and disbursement require executive management policy approval.'
    : 'No rates configured. Nothing accrues until management sets a rate in Settings.';

  db.prepare(`
    INSERT INTO user_incentives (user_id, month, points_earned, target_met, tier_name, estimated_incentive_inr, status, notes, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'accrued', ?, ?)
    ON CONFLICT(user_id, month) DO UPDATE SET
      points_earned=excluded.points_earned,
      target_met=excluded.target_met,
      tier_name=excluded.tier_name,
      estimated_incentive_inr=excluded.estimated_incentive_inr,
      notes=excluded.notes,
      updated_at=excluded.updated_at
  `).run(userId, month, pointsEarned, progress.is_target_met ? 1 : 0, tierName, estimatedIncentive, notes, now);

  return {
    month,
    points_earned: pointsEarned,
    deals_won: dealsWon,
    target_met: progress.is_target_met,
    tier_name: tierName,
    estimated_incentive_inr: estimatedIncentive,
    status: 'accrued',
    // True while no money is configured, so the UI hides the amount and the redeem button
    // rather than showing staff a confident ₹0.
    amounts_hidden: incentiveAmountsHidden(),
    redemption_enabled: accrues && rules.redemption_enabled,
    redemption_policy: 'pending_management_decision',
    notes,
  };
}

// Called from other routers at the moment a lead is won, a service visit completes, or
// positive feedback (rating >= 4) is submitted. `awardedBy` is null for automatic awards.
function awardPoints(userId, points, reason, entityType, entityId, awardedBy) {
  if (!userId || !points) return false;
  const boundEntityId = entityId != null ? String(entityId) : null;
  db.prepare(`INSERT INTO reward_points (user_id, points, reason, entity_type, entity_id, awarded_by, created_at)
    VALUES (?,?,?,?,?,?,?)`).run(userId, points, reason, entityType || null, boundEntityId, awardedBy || null, Date.now());

  // Auto-evaluate achievements and update incentive tracking (only for non-achievement awards to prevent recursion)
  if (reason && !reason.startsWith('achievement_')) {
    try {
      evaluateAndAwardAchievements(userId);
      calculateIncentives(userId);
    } catch (err) {
      console.warn('[rewards] Error evaluating achievements/incentives:', err.message);
    }
  }
  return true;
}

// GET /api/rewards/leaderboard?period=month|all — ranked totals, closest to first place first
//
// SCOPING (fixed): this used to return EVERY active user in the company to any authenticated
// caller, so a branch head could read the points totals of staff in other branches. Ranking
// colleagues across branches is not a branch head's business, and the totals are commercially
// sensitive, so the leaderboard is now scoped to the caller's own branch/city via the shared
// branch-scope helper. super_admin keeps company-wide visibility, which is the one role for whom
// a company-wide leaderboard is the actual intent. An individual contributor sees themselves only.
router.get('/leaderboard', (req, res) => {
  const period = req.query.period === 'month' ? Date.now() - 30 * 24 * 60 * 60 * 1000 : null;

  const base = `
    FROM users u LEFT JOIN reward_points r ON r.user_id = u.id ${period ? 'AND r.created_at >= ?' : ''}
    WHERE u.is_active = 1
  `;
  const select = `SELECT u.id as user_id, u.name, u.tier, u.state, COALESCE(SUM(r.points), 0) as total_points `;

  // userPredicateFromScope returns an empty predicate for an unrestricted (super_admin) scope,
  // which is exactly the company-wide leaderboard that role should see.
  const pred = userPredicateFromScope(resolveBranchScope(req.user));
  const rows = pred.sql
    ? db.prepare(`${select}${base} AND ${pred.sql} GROUP BY u.id ORDER BY total_points DESC, u.name ASC`)
        .all(...(period ? [period] : []), ...pred.params)
    : db.prepare(`${select}${base} GROUP BY u.id ORDER BY total_points DESC, u.name ASC`)
        .all(...(period ? [period] : []));

  res.json(rows.map((r, i) => ({ ...r, rank: i + 1 })));
});

// GET /api/rewards/me — own total + recent point history + targets & achievements overview
router.get('/me', (req, res) => {
  const total = db.prepare('SELECT COALESCE(SUM(points),0) as total FROM reward_points WHERE user_id = ?').get(req.user.id).total;
  const history = db.prepare('SELECT * FROM reward_points WHERE user_id = ? ORDER BY created_at DESC LIMIT 50').all(req.user.id);
  const achievements = db.prepare('SELECT * FROM user_achievements WHERE user_id = ? ORDER BY awarded_at DESC').all(req.user.id);
  const targets = calculateTargetProgress(req.user.id);
  const incentives = calculateIncentives(req.user.id);
  const showAmounts = canSeeIncentiveAmounts(req.user);

  res.json({
    total_points: total,
    history,
    achievements,
    targets,
    // Staff who may not see amounts get the tracking fields (points, target met, tier) but no
    // rupee figure — showing a confident ₹0 that nobody can claim is worse than showing nothing.
    incentives: showAmounts
      ? incentives
      : {
        ...incentives,
        estimated_incentive_inr: null,
        amounts_hidden: true,
        notes: 'Incentive amounts are not shown until management sets the rates in Settings.',
      },
    incentive_rates: getIncentiveRules(),
  });
});

// GET /api/rewards/targets — view targets and current progress for a user and month
router.get('/targets', (req, res) => {
  const { managementScopeAllows } = require('./leads');
  const targetUserId = req.query.user_id ? parseInt(req.query.user_id, 10) : req.user.id;
  const month = req.query.month || getMonthBounds().month;

  const targetUser = db.prepare('SELECT id, name, tier, state FROM users WHERE id = ?').get(targetUserId);
  if (!targetUser) return res.status(404).json({ error: 'User not found' });

  // Self can view own; managers can view if within scope
  if (targetUserId !== req.user.id && !managementScopeAllows(req.user, targetUser.state)) {
    return res.status(403).json({ error: 'Access denied: user is outside your management scope' });
  }

  const progress = calculateTargetProgress(targetUserId, month);
  res.json({
    user_id: targetUserId,
    user_name: targetUser.name,
    user_tier: targetUser.tier,
    ...progress,
  });
});

// POST /api/rewards/targets — set monthly targets for a user (managers within scope only)
// Sales Head / Sales Director also set targets for their (all-India) team; scope is still checked per user below.
router.post('/targets', requireTier(...MANAGEMENT_TIERS, 'sales_head', 'sales_director'), (req, res) => {
  const { managementScopeAllows } = require('./leads');
  const { user_id, month, target_won_deals, target_calls, target_service_sla } = req.body;

  if (!user_id) return res.status(400).json({ error: 'user_id is required' });

  const targetUser = db.prepare('SELECT id, name, state FROM users WHERE id = ?').get(user_id);
  if (!targetUser) return res.status(404).json({ error: 'Target user not found' });

  if (!managementScopeAllows(req.user, targetUser.state)) {
    return res.status(403).json({ error: 'Forbidden: this user is outside your state management scope' });
  }

  const { month: normalizedMonth } = getMonthBounds(month);
  const wonDeals = Math.max(0, parseInt(target_won_deals, 10) || 0);
  const calls = Math.max(0, parseInt(target_calls, 10) || 0);
  const serviceSla = Math.max(0, parseInt(target_service_sla, 10) || 0);
  // Team tracker (23 Oct 2026): optional monthly revenue target in rupees (set by management; never defaulted).
  let revenueTarget = null;
  if (req.body.target_revenue !== undefined && req.body.target_revenue !== null && req.body.target_revenue !== '') {
    revenueTarget = Number(req.body.target_revenue);
    if (!Number.isFinite(revenueTarget) || revenueTarget < 0 || revenueTarget > 1e11) return res.status(400).json({ error: 'Revenue target must be a rupee amount of 0 or more' });
  }
  const before = db.prepare('SELECT * FROM user_targets WHERE user_id = ? AND month = ?').get(user_id, normalizedMonth) || null;

  const now = Date.now();
  db.prepare(`
    INSERT INTO user_targets (user_id, month, target_won_deals, target_calls, target_service_sla, target_revenue, created_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, month) DO UPDATE SET
      target_won_deals = excluded.target_won_deals,
      target_calls = excluded.target_calls,
      target_service_sla = excluded.target_service_sla,
      target_revenue = COALESCE(excluded.target_revenue, user_targets.target_revenue),
      updated_at = excluded.updated_at
  `).run(user_id, normalizedMonth, wonDeals, calls, serviceSla, revenueTarget, req.user.id, now, now);

  audit(req.user.id, 'target_set', 'user_targets', `${user_id}:${normalizedMonth}`, {
    target_won_deals: wonDeals,
    target_calls: calls,
    target_service_sla: serviceSla,
    ...(revenueTarget !== null ? { target_revenue: revenueTarget } : {}),
    previous: before ? { target_won_deals: before.target_won_deals, target_calls: before.target_calls, target_revenue: before.target_revenue ?? null } : null,
    target_user_id: user_id,
  });

  // Evaluate achievements in case target is instantly met
  evaluateAndAwardAchievements(user_id, normalizedMonth);
  const progress = calculateTargetProgress(user_id, normalizedMonth);

  res.status(200).json({
    ok: true,
    message: `Monthly targets for ${targetUser.name} (${normalizedMonth}) updated successfully`,
    progress,
  });
});

// GET /api/rewards/achievements — list unlocked achievements and catalog
router.get('/achievements', (req, res) => {
  const { managementScopeAllows } = require('./leads');
  const targetUserId = req.query.user_id ? parseInt(req.query.user_id, 10) : req.user.id;

  const targetUser = db.prepare('SELECT id, name, state FROM users WHERE id = ?').get(targetUserId);
  if (!targetUser) return res.status(404).json({ error: 'User not found' });

  if (targetUserId !== req.user.id && !managementScopeAllows(req.user, targetUser.state)) {
    return res.status(403).json({ error: 'Access denied: user is outside your management scope' });
  }

  // Ensure any pending achievements are evaluated
  evaluateAndAwardAchievements(targetUserId);

  const unlocked = db.prepare(`
    SELECT * FROM user_achievements 
    WHERE user_id = ? 
    ORDER BY awarded_at DESC
  `).all(targetUserId);

  res.json({
    user_id: targetUserId,
    user_name: targetUser.name,
    unlocked,
    catalog: ACHIEVEMENT_CATALOG.map((b) => ({
      badge_key: b.badge_key,
      title: b.title,
      description: b.description,
      points: b.points,
    })),
  });
});

// POST /api/rewards/achievements/check — trigger evaluation of achievements
router.post('/achievements/check', (req, res) => {
  const newlyAwarded = evaluateAndAwardAchievements(req.user.id);
  res.json({ ok: true, newly_awarded: newlyAwarded });
});

// GET /api/rewards/incentives — tracking view of accrued incentives
router.get('/incentives', (req, res) => {
  const { managementScopeAllows } = require('./leads');
  const targetUserId = req.query.user_id ? parseInt(req.query.user_id, 10) : req.user.id;
  const month = req.query.month || new Date().toISOString().slice(0, 7);

  const targetUser = db.prepare('SELECT id, name, state FROM users WHERE id = ?').get(targetUserId);
  if (!targetUser) return res.status(404).json({ error: 'User not found' });

  if (targetUserId !== req.user.id && !managementScopeAllows(req.user, targetUser.state)) {
    return res.status(403).json({ error: 'Access denied: user is outside your management scope' });
  }

  const incentives = calculateIncentives(targetUserId, month);
  const showAmounts = canSeeIncentiveAmounts(req.user);

  res.json({
    user_id: targetUserId,
    user_name: targetUser.name,
    ...incentives,
    estimated_incentive_inr: showAmounts ? incentives.estimated_incentive_inr : null,
    incentive_rates: getIncentiveRules(),
  });
});

// POST /api/rewards/incentives/redeem — Clean hook for redemption (tracking only, redemption locked)
// STANDING RULE: nothing is ever paid out here. While rates are unconfigured the endpoint says so
// plainly and returns no rupee figure, because staff must not be shown a balance they cannot claim.
router.post('/incentives/redeem', (req, res) => {
  const rules = getIncentiveRules();
  const incentives = calculateIncentives(req.user.id);
  const showAmounts = canSeeIncentiveAmounts(req.user) && incentives.estimated_incentive_inr > 0;

  audit(req.user.id, 'incentive_redemption_attempted', 'user_incentives', `${req.user.id}:${incentives.month}`, {
    points_earned: incentives.points_earned,
    status: 'held_pending_management_decision',
  });

  if (incentiveAmountsHidden()) {
    return res.status(200).json({
      success: false,
      action: 'redemption_held',
      status: 'pending_management_decision',
      message: 'Incentive rates have not been set yet, so there is no balance to redeem. Management must set the rates in Settings first.',
      amounts_hidden: true,
      accrued_incentive_inr: null,
      points_earned: incentives.points_earned,
      hook_available: true,
    });
  }

  if (!rules.redemption_enabled) {
    return res.status(200).json({
      success: false,
      action: 'redemption_held',
      status: 'pending_management_decision',
      message: 'Incentive redemption is currently locked pending executive management policy decision. Accrued incentive balance remains safely tracked.',
      accrued_incentive_inr: showAmounts ? incentives.estimated_incentive_inr : null,
      points_earned: incentives.points_earned,
      hook_available: true,
    });
  }

  return res.status(200).json({
    success: false,
    action: 'redemption_held',
    status: 'pending_management_decision',
    message: 'Incentive redemption is still a tracking-only hook. No payout has been made.',
    accrued_incentive_inr: showAmounts ? incentives.estimated_incentive_inr : null,
    points_earned: incentives.points_earned,
    hook_available: true,
  });
});

// GET /api/rewards/kudos — list recent kudos
router.get('/kudos', (req, res) => {
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const userIdFilter = req.query.user_id ? parseInt(req.query.user_id, 10) : null;

  const rows = db.prepare(`
    SELECT k.*, 
           u_from.name as from_user_name, u_from.tier as from_user_tier,
           u_to.name as to_user_name, u_to.tier as to_user_tier
    FROM employee_kudos k
    JOIN users u_from ON u_from.id = k.from_user_id
    JOIN users u_to ON u_to.id = k.to_user_id
    ${userIdFilter ? 'WHERE k.to_user_id = ?' : ''}
    ORDER BY k.created_at DESC LIMIT ?
  `).all(...(userIdFilter ? [userIdFilter, limit] : [limit]));

  res.json(rows);
});

// POST /api/rewards/kudos — managers post recognition for team members within scope
router.post('/kudos', requireTier(...MANAGEMENT_TIERS), (req, res) => {
  const { managementScopeAllows } = require('./leads');
  const { to_user_id, message, badge_icon } = req.body;

  if (!to_user_id) return res.status(400).json({ error: 'to_user_id is required' });

  const target = db.prepare('SELECT id, name, state FROM users WHERE id = ?').get(to_user_id);
  if (!target) return res.status(404).json({ error: 'Target user not found' });

  if (!managementScopeAllows(req.user, target.state)) {
    return res.status(403).json({ error: 'Forbidden: this user is outside your state management scope' });
  }

  const cleanMessage = String(message || '').trim();
  if (!cleanMessage) {
    return res.status(400).json({ error: 'Recognition message cannot be empty' });
  }
  if (cleanMessage.length > 280) {
    return res.status(400).json({ error: 'Recognition message must be 280 characters or fewer' });
  }

  const icon = String(badge_icon || '👏').slice(0, 10);
  const now = Date.now();
  const points = KUDOS_POINTS;

  const resDb = db.prepare(`
    INSERT INTO employee_kudos (from_user_id, to_user_id, message, badge_icon, points, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(req.user.id, target.id, cleanMessage, icon, points, now);

  const kudosId = resDb.lastInsertRowid;

  // Award bonus points to the recognized employee
  awardPoints(target.id, points, 'kudos_received', 'kudos', String(kudosId), req.user.id);

  // Send internal notification to recognized employee
  const senderName = req.user.name || 'Your Manager';
  try {
    db.prepare(`
      INSERT INTO notifications (type, entity_type, entity_id, day_offset, user_id, title, message, status, sent_at)
      VALUES ('reward', 'kudos', ?, 0, ?, ?, ?, 'sent', ?)
    `).run(
      String(kudosId),
      target.id,
      `🌟 Kudos from ${senderName}`,
      `"${cleanMessage}" (+${points} reward points)`,
      now
    );
  } catch (_) {}

  audit(req.user.id, 'kudos_posted', 'user', target.id, {
    kudos_id: kudosId,
    message: cleanMessage,
    badge_icon: icon,
    points,
  });

  res.status(201).json({
    ok: true,
    kudos_id: kudosId,
    message: `Kudos posted for ${target.name}!`,
  });
});

// POST /api/rewards — manual spot award (management tiers or admin only)
router.post('/', requireTier(...MANAGEMENT_TIERS), (req, res) => {
  const { managementScopeAllows } = require('./leads');
  const { user_id, points, reason } = req.body;
  const target = db.prepare('SELECT id, state FROM users WHERE id = ?').get(user_id);
  if (!target) return res.status(404).json({ error: 'User not found' });
  if (!managementScopeAllows(req.user, target.state)) {
    return res.status(403).json({ error: 'This user is outside your state' });
  }
  const pts = parseInt(points, 10);
  if (!Number.isInteger(pts) || pts === 0) return res.status(400).json({ error: 'points must be a non-zero integer' });
  awardPoints(target.id, pts, 'manual_award', 'note', reason || null, req.user.id);
  audit(req.user.id, 'reward_awarded', 'user', target.id, { points: pts, reason: reason || null });
  res.status(201).json({ ok: true });
});

module.exports = router;
module.exports.awardPoints = awardPoints;
module.exports.POINT_VALUES = REWARDS_POINT_CONFIG.awardReasons;
module.exports.REWARDS_POINT_CONFIG = REWARDS_POINT_CONFIG;
module.exports.canSeeIncentiveAmounts = canSeeIncentiveAmounts;
module.exports.getPointValue = getPointValue;
module.exports.calculateTargetProgress = calculateTargetProgress;
module.exports.evaluateAndAwardAchievements = evaluateAndAwardAchievements;
module.exports.calculateIncentives = calculateIncentives;
module.exports.getMonthBounds = getMonthBounds;
