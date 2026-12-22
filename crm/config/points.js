/**
 * config/points.js
 *
 * THE single named place where every "how many points is this worth?" number lives.
 *
 * Before this file existed the same values were hard-coded in at least four places
 * (routes/settings.js DEFAULT_POINT_VALUES, routes/rewards.js POINT_VALUES, the achievement
 * `points:` fields, and `const points = 5` in the kudos handler), which meant changing a
 * reward meant finding all of them. They now all read from here.
 *
 * `award_reasons` is a Settings-backed overlay on top of `AWARD_POINT_VALUES` — a Super Admin
 * can change the automatic award reasons at runtime without a deploy (see routes/settings.js
 * `getPointValue`). The achievement and kudos values below are the code-side defaults for
 * achievements, which are awarded by the engine rather than by staff, and are not runtime-editable.
 */

/**
 * Points for the automatic award reasons (lead_won, service_completed, positive_feedback).
 * Runtime-editable by Super Admin via Settings > Point Values; these are the fallbacks.
 */
const AWARD_POINT_VALUES = Object.freeze({
  lead_won: 20,
  service_completed: 10,
  positive_feedback: 15,
  kudos_received: 5,
});

/**
 * Achievement badge catalog — the single source for both the award and the catalog the UI shows.
 * `monthly: true` means the badge is tracked per calendar month.
 */
const ACHIEVEMENT_CATALOG = Object.freeze([
  Object.freeze({
    badge_key: 'first_deal',
    title: 'First Deal Closed',
    description: 'Closed your first packaging machinery equipment deal!',
    points: 50,
    monthly: false,
  }),
  Object.freeze({
    badge_key: 'target_hit',
    title: 'Target Crusher',
    description: 'Achieved 100% of monthly targets!',
    points: 100,
    monthly: true,
  }),
  Object.freeze({
    badge_key: 'century_caller',
    title: 'Century Club',
    description: 'Completed 100 customer communications in a single month!',
    points: 75,
    monthly: true,
  }),
  Object.freeze({
    badge_key: 'five_star_master',
    title: '5-Star Champion',
    description: 'Earned 3+ positive customer feedback ratings!',
    points: 40,
    monthly: false,
  }),
]);

/** Points a manager's Kudos post is worth. */
const KUDOS_POINTS = 5;

/**
 * Named config object — the thing the rest of the code imports.
 */
const REWARDS_POINT_CONFIG = Object.freeze({
  awardReasons: AWARD_POINT_VALUES,
  achievements: ACHIEVEMENT_CATALOG,
  kudosPoints: KUDOS_POINTS,
});

/**
 * Looks up one achievement badge definition by key.
 * @param {string} badgeKey
 * @returns {Object|undefined}
 */
function achievementByKey(badgeKey) {
  return ACHIEVEMENT_CATALOG.find((b) => b.badge_key === badgeKey);
}

module.exports = {
  REWARDS_POINT_CONFIG,
  AWARD_POINT_VALUES,
  ACHIEVEMENT_CATALOG,
  KUDOS_POINTS,
  achievementByKey,
};
