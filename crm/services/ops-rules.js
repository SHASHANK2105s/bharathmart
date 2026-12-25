'use strict';

/**
 * Operations rules (25 Nov 2026, owner: "add the controls required to the Super Admin panel" after the Service Engineer,
 * Production and Purchase reviews). Three switches the Super Admin sets in Setup → Operations rules:
 *
 *   service_require_punch_in   true  = a service engineer gets tickets automatically only after punching in today
 *                                       (the rule so far); false = everyone not on a break is considered
 *                                       (services/service-assignment.js).
 *   production_require_target  false = as before; true = Production cannot update stages of a job that has no target
 *                                       completion date (job plan, else the order's agreed delivery date)
 *                                       (services/production-panel.js setStage).
 *   purchase_po_limit          0     = only the Super Admin approves purchase orders (company policy, 10 Nov 2026);
 *                                       > 0 = a Purchase user with the approve right may also approve a PO whose priced
 *                                       value is at or below this amount in rupees (never their own PO; a PO with an
 *                                       unpriced line always goes to the Super Admin) (services/purchase-panel.js).
 *   marketing_budget_warn_pct  80    = a campaign counts as "near budget" from this share of its approved budget, and the
 *                                       Super Admin is told once when a logged spend crosses it (routes/marketing.js).
 *   se_guided_next_step        true  = the Sales Engineer customer workspace shows "Next step" (what happened, what to do,
 *                                       what the CRM does, who is responsible, when it is due); false = hidden
 *                                       (services/next-action.js). Business choice; IT only monitors it.
 *   se_auto_day_plan           true  = the CRM builds each Sales Engineer's plan for the day and the summary at check-out
 *                                       (services/se-day-plan.js); false = the lists as before, no plan and no summary.
 *   se_team_summary_time       '19:00' = when State Head / Branch Head / Sales Manager get the team's day in the bell;
 *                                       '' = not sent.
 *   se_manager_priority        true  = State Head / Branch Head / Sales Manager may put a customer first in a Sales Engineer's
 *                                       plan for today, with a reason (services/se-control.js); false = only the Super Admin.
 *   dealer_enforce_agreement   false = as before; true = a dealer can register a new enquiry only while the dealer
 *                                       agreement is valid and only for the dealership's authorised products
 *                                       (routes/leads.js POST /).
 *
 * Purchase requests carry no prices, so they always go to the Super Admin. Who may create AMC contracts is the
 * existing role permission matrix (AMC Management "Create"), not a rule here.
 */
const db = require('../db');

const DEFAULTS = { service_require_punch_in: true, production_require_target: false, purchase_po_limit: 0, marketing_budget_warn_pct: 80, dealer_enforce_agreement: false, se_guided_next_step: true, se_auto_day_plan: true, se_team_summary_time: '19:00', se_manager_priority: true };
const KEYS = { service_require_punch_in: 'ops_service_require_punch_in', production_require_target: 'ops_production_require_target', purchase_po_limit: 'ops_purchase_po_limit', marketing_budget_warn_pct: 'ops_marketing_budget_warn_pct', dealer_enforce_agreement: 'ops_dealer_enforce_agreement', se_guided_next_step: 'ops_se_guided_next_step' };

const TIME_OK = /^$|^(1[6-9]|2[0-2]):[0-5]\d$/; // '' = off, else 16:00 to 22:59
function read(key) {
  try { const r = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key); return r ? JSON.parse(r.value) : undefined; } catch (_) { return undefined; }
}
function write(key, value) {
  db.prepare(`INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`).run(key, JSON.stringify(value), Date.now());
}

function getRules() {
  const p = read(KEYS.service_require_punch_in); const t = read(KEYS.production_require_target); const l = Number(read(KEYS.purchase_po_limit)); const w = Number(read(KEYS.marketing_budget_warn_pct)); const de = read(KEYS.dealer_enforce_agreement); const gn = read(KEYS.se_guided_next_step);
  return {
    service_require_punch_in: typeof p === 'boolean' ? p : DEFAULTS.service_require_punch_in,
    production_require_target: typeof t === 'boolean' ? t : DEFAULTS.production_require_target,
    purchase_po_limit: Number.isFinite(l) && l >= 0 && l <= 1e8 ? Math.round(l) : DEFAULTS.purchase_po_limit,
    marketing_budget_warn_pct: Number.isInteger(w) && w >= 50 && w <= 100 ? w : DEFAULTS.marketing_budget_warn_pct,
    dealer_enforce_agreement: typeof de === 'boolean' ? de : DEFAULTS.dealer_enforce_agreement,
    se_guided_next_step: typeof gn === 'boolean' ? gn : DEFAULTS.se_guided_next_step,
    se_auto_day_plan: typeof read('ops_se_auto_day_plan') === 'boolean' ? read('ops_se_auto_day_plan') : DEFAULTS.se_auto_day_plan,
    se_manager_priority: typeof read('ops_se_manager_priority') === 'boolean' ? read('ops_se_manager_priority') : DEFAULTS.se_manager_priority,
    se_team_summary_time: TIME_OK.test(String(read('ops_se_team_summary_time') ?? 'x')) ? read('ops_se_team_summary_time') : DEFAULTS.se_team_summary_time,
  };
}

/** Validates and saves; returns { rules } or { error }. */
function saveRules(input) {
  const b = input || {};
  if (typeof b.service_require_punch_in !== 'boolean') return { error: 'Engineer punch-in: choose on or off' };
  if (typeof b.production_require_target !== 'boolean') return { error: 'Production target date: choose on or off' };
  const l = Number(b.purchase_po_limit);
  if (!Number.isFinite(l) || l < 0 || l > 1e8 || Math.round(l) !== l) return { error: 'Purchase order limit: a whole amount in rupees, 0 to 10,00,00,000 (0 = only the Super Admin)' };
  // Older callers may leave the budget warning out: keep the current value.
  const w = b.marketing_budget_warn_pct === undefined ? getRules().marketing_budget_warn_pct : Number(b.marketing_budget_warn_pct);
  if (!Number.isInteger(w) || w < 50 || w > 100) return { error: 'Campaign budget warning: a whole percentage, 50 to 100' };
  const de = b.dealer_enforce_agreement === undefined ? getRules().dealer_enforce_agreement : b.dealer_enforce_agreement;
  if (typeof de !== 'boolean') return { error: 'Dealer agreement rule: choose on or off' };
  // 18 Dec 2026 (Sales Engineer Batch 2): the "Next step" guide in the customer workspace. Older callers keep the value.
  const gn = b.se_guided_next_step === undefined ? getRules().se_guided_next_step : b.se_guided_next_step;
  if (typeof gn !== 'boolean') return { error: 'Sales Engineer next-step guide: choose on or off' };
  // 18 Dec 2026 (Sales Engineer Batch 4): automatic day plan and the managers' team summary. Older callers keep the values.
  const dp = b.se_auto_day_plan === undefined ? getRules().se_auto_day_plan : b.se_auto_day_plan;
  if (typeof dp !== 'boolean') return { error: 'Automatic day plan: choose on or off' };
  const ts = b.se_team_summary_time === undefined ? getRules().se_team_summary_time : String(b.se_team_summary_time || '');
  if (!TIME_OK.test(ts)) return { error: 'Team summary time: 16:00 to 22:59, or empty for no summary' };
  const mp = b.se_manager_priority === undefined ? getRules().se_manager_priority : b.se_manager_priority;
  if (typeof mp !== 'boolean') return { error: 'Managers may put a customer first: choose on or off' };
  write('ops_se_manager_priority', mp);
  write('ops_se_auto_day_plan', dp); write('ops_se_team_summary_time', ts);
  write(KEYS.se_guided_next_step, gn);
  write(KEYS.dealer_enforce_agreement, de);
  write(KEYS.marketing_budget_warn_pct, w);
  write(KEYS.service_require_punch_in, b.service_require_punch_in);
  write(KEYS.production_require_target, b.production_require_target);
  write(KEYS.purchase_po_limit, l);
  return { rules: getRules() };
}

module.exports = { getRules, saveRules, DEFAULTS };
