'use strict';
/**
 * Salesman discount rule (1 Dec 2026, owner: "the Sales Engineer must strictly be made to send a quotation with at most a
 * 3 percent discount to the customer; if it is above that it must reach the State Head instead of the admin").
 *
 *   - A quotation a Sales Engineer creates or revises with a discount up to `self_max_pct` (default 3%), counted on the
 *     whole quotation or on any single machine, needs no approval: he may send it to the customer himself.
 *   - Above that (or when he ticks "send for approval"), it waits for the State Head of the customer's state, who may
 *     approve it as asked, at a lower discount, send it back or reject it. The Super Admin can still decide too.
 *   - When no active State Head covers the customer's state, it goes to the Super Admin, so nothing is stuck.
 *   - (Later the same day, owner: "all approvals to the State Head") every other approval a salesperson's quotation needs
 *     - a price below the floor price, a custom machine, a high value - goes to the State Head as well.
 * Stored as the Super Admin setting `salesman_discount_rule` (Setup > Price list & discounts).
 *
 * Payment instalments (same day, owner: "the quotation must have max 4 instalments"): a quotation may carry a payment
 * plan of 1 to 4 instalments (percentages adding up to 100), printed on the PDF and copied to the order's payment
 * plan when the order is created.
 */
const db = require('../db');

const KEY = 'salesman_discount_rule';
// state_head_max_pct (3 Dec 2026, State Head panel spec: "approvals only within their configured limits; approval limits
// configurable"): the State Head approves a salesman's discount up to this %; above it the request goes to the Super
// Admin. 100 = no cap (the owner's 1 Dec rule).
// branch_head_max_pct (3 Dec 2026, Branch Head panel spec: "use the Branch Head's separately configured approval limits;
// never copy the State Head's"): 0 = the Branch Head does not approve (requests go to the State Head, as before). When
// the Super Admin sets it, a salesman's discount up to this % waits for the Branch Head of the customer's branch; above
// it the State Head (up to state_head_max_pct), then the Super Admin.
const DEFAULT = { enabled: true, self_max_pct: 3, state_head_max_pct: 100, branch_head_max_pct: 0 };
// 1 Dec 2026 (owner: "instead of all the approvals reaching the Super Admin, make them reach the State Head"): every
// salesperson below the State Head.
const RULE_TIERS = ['sales_engineer', 'inside_sales', 'sales_manager', 'branch_head'];
const MAX_INSTALMENTS = 4;

function readRaw() {
  try { const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(KEY); return row ? JSON.parse(row.value) : null; } catch (_) { return null; }
}
function get() {
  const v = readRaw() || {};
  const pct = Number(v.self_max_pct);
  const sh = Number(v.state_head_max_pct);
  const bh = Number(v.branch_head_max_pct);
  return { enabled: v.enabled === undefined ? DEFAULT.enabled : !!v.enabled, self_max_pct: Number.isFinite(pct) && pct >= 0 && pct <= 50 ? pct : DEFAULT.self_max_pct,
    state_head_max_pct: Number.isFinite(sh) && sh >= 0 && sh <= 100 ? sh : DEFAULT.state_head_max_pct,
    branch_head_max_pct: Number.isFinite(bh) && bh >= 0 && bh <= 100 ? bh : DEFAULT.branch_head_max_pct };
}
function validate(input) {
  const out = { ...get() };
  if (input.enabled !== undefined) out.enabled = !!input.enabled;
  if (input.self_max_pct !== undefined) {
    const pct = Number(input.self_max_pct);
    if (!Number.isFinite(pct) || pct < 0 || pct > 50) { const e = new Error('The salesman\'s own discount limit must be between 0 and 50 %'); e.status = 400; throw e; }
    out.self_max_pct = Math.round(pct * 100) / 100;
  }
  if (input.state_head_max_pct !== undefined) {
    const sh = Number(input.state_head_max_pct);
    if (!Number.isFinite(sh) || sh < 0 || sh > 100) { const e = new Error("The State Head's approval limit must be between 0 and 100 %"); e.status = 400; throw e; }
    out.state_head_max_pct = Math.round(sh * 100) / 100;
  }
  if (input.branch_head_max_pct !== undefined) {
    const bh = Number(input.branch_head_max_pct);
    if (!Number.isFinite(bh) || bh < 0 || bh > 100) { const e = new Error("The Branch Head's approval limit must be between 0 and 100 % (0 = the Branch Head does not approve)"); e.status = 400; throw e; }
    out.branch_head_max_pct = Math.round(bh * 100) / 100;
  }
  if (out.branch_head_max_pct > 0 && out.branch_head_max_pct <= out.self_max_pct) { const e = new Error("The Branch Head's limit must be above the salesman's own limit (or 0 = off)"); e.status = 400; throw e; }
  if (out.branch_head_max_pct > out.state_head_max_pct) { const e = new Error("The Branch Head's limit cannot be above the State Head's"); e.status = 400; throw e; }
  if (out.state_head_max_pct < out.self_max_pct) { const e = new Error("The State Head's limit cannot be below the salesman's own limit"); e.status = 400; throw e; }
  return out;
}

/** Does the rule apply to quotations this user creates? */
function appliesTo(user) {
  return !!user && RULE_TIERS.includes(user.tier) && user.role !== 'admin' && get().enabled;
}

/** Active Branch Heads of the customer's branch (same scope rule as the approval notifications), excluding `exceptId`. */
function branchHeadsFor(lead, exceptId) {
  if (!lead) return [];
  try {
    const { quotationVisible } = require('../routes/quotations');
    return db.prepare("SELECT * FROM users WHERE tier = 'branch_head' AND is_active = 1").all()
      .filter((u) => Number(u.id) !== Number(exceptId) && quotationVisible(lead, u)).map((u) => ({ id: u.id, name: u.name, branch: u.branch, state: u.state }));
  } catch (_) { return []; }
}

/** Active State Heads who can see this customer (same scope rule as the approval notifications). */
function stateHeadsFor(lead) {
  if (!lead) return [];
  try {
    const { quotationVisible } = require('../routes/quotations');
    return db.prepare("SELECT id, name, state FROM users WHERE tier = 'state_head' AND is_active = 1").all()
      .filter((u) => { const full = db.prepare('SELECT * FROM users WHERE id = ?').get(u.id); return quotationVisible(lead, full); });
  } catch (_) { return []; }
}

/**
 * The routing for a salesman's quotation: { needs, tier, rule } where tier is 'state_head' (rule = 'state_head') or
 * 'super_admin' when no State Head covers the customer. `pct` = the highest discount on the quotation or any line.
 */
function route({ pct, reviewRequested, lead, creatorId, noBranch }) {
  const r = get();
  const needs = !!reviewRequested || (Number(pct) || 0) > r.self_max_pct + 1e-9;
  if (!needs) return { needs: false, tier: null, rule: null, self_max_pct: r.self_max_pct };
  // Within the Branch Head's own limit (when the Super Admin has set one) the Branch Head of the customer's branch
  // decides. Price exceptions (floor price, custom machine, high value) never stop at the Branch Head (noBranch).
  if (!noBranch && r.branch_head_max_pct > 0 && (Number(pct) || 0) <= r.branch_head_max_pct + 1e-9) {
    const bhs = branchHeadsFor(lead, creatorId);
    if (bhs.length) return { needs: true, tier: 'branch_head', rule: 'branch_head', self_max_pct: r.self_max_pct, branch_head_max_pct: r.branch_head_max_pct, approvers: bhs };
  }
  const heads = stateHeadsFor(lead);
  // Above the State Head's configured limit the Super Admin decides.
  if ((Number(pct) || 0) > r.state_head_max_pct + 1e-9) return { needs: true, tier: 'super_admin', rule: null, self_max_pct: r.self_max_pct, state_head_max_pct: r.state_head_max_pct, approvers: [], above_state_head: true };
  return heads.length ? { needs: true, tier: 'state_head', rule: 'state_head', self_max_pct: r.self_max_pct, approvers: heads }
    : { needs: true, tier: 'super_admin', rule: null, self_max_pct: r.self_max_pct, approvers: [] };
}

/** A State Head deciding a quotation routed by this rule decides it within the configured limit (stateHeadLimit). */
function stateHeadLimit() { return get().state_head_max_pct; }
function branchHeadLimit() { return get().branch_head_max_pct; }
/** The rule approver deciding this quotation, if the user is one: 'state_head' / 'branch_head' / null. */
function ruleDecider(q, user) {
  if (!q || !user) return null;
  if (q.approval_rule === 'state_head' && user.tier === 'state_head') return 'state_head';
  if (q.approval_rule === 'branch_head' && user.tier === 'branch_head') return 'branch_head';
  return null;
}
function ruleLimit(kind) { return kind === 'branch_head' ? branchHeadLimit() : stateHeadLimit(); }
function stateHeadDecides(q, user) {
  return !!q && !!user && q.approval_rule === 'state_head' && user.tier === 'state_head';
}

function ensureColumns() {
  try {
    const cols = db.prepare('PRAGMA table_info(quotations)').all().map((c) => c.name);
    if (cols.length && !cols.includes('approval_rule')) db.exec('ALTER TABLE quotations ADD COLUMN approval_rule TEXT');
    if (cols.length && !cols.includes('payment_plan')) db.exec('ALTER TABLE quotations ADD COLUMN payment_plan TEXT');
  } catch (_) { /* added on the next start-up */ }
}

// ---- Payment instalments ---------------------------------------------------------------------------------------------
const STAGES = {
  advance: 'Advance with the purchase order',
  drawing: 'On approval of the drawing / design',
  before_dispatch: 'Before dispatch',
  on_delivery: 'On delivery',
  after_installation: 'After installation',
  after_trial: 'After trial run / handover',
  custom: 'Other',
};
// The order payment plan's milestones (services/collections.js MILESTONES) each stage maps to.
const STAGE_MILESTONE = { advance: 'order_confirmed', drawing: 'order_confirmed', before_dispatch: 'dispatch', on_delivery: 'dispatch', after_installation: 'installation', after_trial: 'installation', custom: 'order_confirmed' };

/** Validates a quotation payment plan. Returns { plan } (null when none given) or throws a 400 error. */
function cleanPlan(input) {
  if (input === undefined || input === null || input === '' || (Array.isArray(input) && !input.length)) return { plan: null };
  if (!Array.isArray(input)) { const e = new Error('payment_plan must be a list of instalments'); e.status = 400; throw e; }
  if (input.length > MAX_INSTALMENTS) { const e = new Error(`At most ${MAX_INSTALMENTS} instalments on a quotation`); e.status = 400; e.code = 'MAX_INSTALMENTS'; throw e; }
  const plan = input.map((raw, i) => {
    const stage = STAGES[raw && raw.stage] ? raw.stage : 'custom';
    const label = String((raw && raw.label) || (stage !== 'custom' ? STAGES[stage] : '')).trim().slice(0, 80);
    const pct = Math.round(Number(raw && raw.pct) * 100) / 100;
    if (!label) { const e = new Error(`Instalment ${i + 1}: say when it is paid`); e.status = 400; throw e; }
    if (!(pct > 0 && pct <= 100)) { const e = new Error(`Instalment ${i + 1}: the percentage must be above 0 and at most 100`); e.status = 400; throw e; }
    return { stage, label, pct };
  });
  const total = Math.round(plan.reduce((a, p) => a + p.pct, 0) * 100) / 100;
  if (Math.abs(total - 100) > 0.01) { const e = new Error(`The instalments add up to ${total}%: they must add up to 100%`); e.status = 400; e.code = 'PLAN_NOT_100'; throw e; }
  return { plan };
}
const planOf = (q) => { try { const p = q && q.payment_plan ? JSON.parse(q.payment_plan) : null; return Array.isArray(p) && p.length ? p : null; } catch (_) { return null; } };
/** "40% advance with the purchase order, 50% before dispatch, 10% after installation" */
function planText(plan) {
  if (!plan || !plan.length) return '';
  return plan.map((p) => `${p.pct}% ${String(p.label).charAt(0).toLowerCase()}${String(p.label).slice(1)}`).join(', ');
}
/** Copies a quotation's plan to a new order's payment plan (only when the order has none yet). */
function planToOrder(q, orderId, user) {
  const plan = planOf(q); if (!plan || !orderId) return null;
  try {
    const collections = require('./collections');
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId); if (!order) return null;
    const has = db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type = 'table' AND name = 'order_payment_plan'").get().n
      && db.prepare('SELECT COUNT(*) n FROM order_payment_plan WHERE order_id = ?').get(orderId).n;
    if (has) return null;
    return collections.savePlan(order, { instalments: plan.map((p) => ({ label: p.label, pct: p.pct, due_type: 'milestone', milestone: STAGE_MILESTONE[p.stage] || 'order_confirmed' })) }, user);
  } catch (_) { return null; }
}

/** One time: requests already waiting with the Super Admin from these roles move to the State Head of the state. */
function migratePending() {
  try {
    ensureColumns();
    const done = db.prepare("SELECT value FROM app_settings WHERE key = 'sdr_pending_moved_v2'").get();
    if (done || !get().enabled) return 0;
    const rows = db.prepare(`SELECT q.id, q.lead_id FROM quotations q JOIN users u ON u.id = q.created_by
      WHERE q.approval_status IN ('pending', 'clarification_requested') AND COALESCE(q.approval_rule, '') = '' AND u.tier IN (${RULE_TIERS.map(() => '?').join(',')})`).all(...RULE_TIERS);
    let moved = 0;
    for (const r of rows) {
      const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(r.lead_id);
      if (!stateHeadsFor(lead).length) continue;
      db.prepare("UPDATE quotations SET required_approver_tier = 'state_head', current_approver_tier = 'state_head', approval_rule = 'state_head' WHERE id = ?").run(r.id);
      moved++;
    }
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('sdr_pending_moved_v2', ?, ?)").run(JSON.stringify({ moved }), Date.now());
    return moved;
  } catch (_) { return 0; }
}

module.exports = { stateHeadLimit, branchHeadLimit, branchHeadsFor, ruleDecider, ruleLimit, migratePending, KEY, DEFAULT, MAX_INSTALMENTS, STAGES, get, validate, appliesTo, stateHeadsFor, route, stateHeadDecides, ensureColumns, cleanPlan, planOf, planText, planToOrder };
