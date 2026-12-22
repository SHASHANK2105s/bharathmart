'use strict';
/**
 * Sales Engineer responsibility completion and remaining payment follow-up (12 Dec 2026, owner workflow
 * "Super Admin – Payment Terms Configuration": "Configure Sales Responsibility Completion Rule (Advance / Specific
 * Milestone / Full Payment)" and "Assign Remaining Payment Follow-ups (Accounts / State Head / Designated Employee)").
 *
 * Super Admin setting `sales_payment_handover`:
 *   completion        'full'        the engineer follows the order until the whole amount is verified (default = the
 *                                   behaviour before this change)
 *                     'advance'     ...until the first instalment is verified
 *                     'instalments' ...until the first N instalments are verified (N = completion_instalments)
 *   remaining_owner   who follows up what is still unpaid after that: 'sales_engineer' (default, no hand-over),
 *                     'accounts', 'state_head' (of the customer's state) or 'designated' (designated_user_id)
 *   min_advance_pct   0 = off. Otherwise a new payment plan's first instalment must be at least this % of the order.
 *
 * Nothing here moves money or confirms a payment: "verified" always means Accounts accepted it (order_payments).
 * Production release and dispatch conditions stay where they are (Accounts clearance / Production dispatch rules) and
 * are independent of this rule. Saved orders keep their own payment plan rows, so editing a template never changes them.
 */
const db = require('../db');

const KEY = 'sales_payment_handover';
const COMPLETIONS = { full: 'Full payment received', advance: 'Advance received', instalments: 'Selected instalments received' };
const OWNERS = { sales_engineer: 'Sales Engineer (no hand-over)', accounts: 'Accounts', state_head: 'State Head of the customer\'s state', designated: 'A designated employee' };
const DEFAULTS = { completion: 'full', completion_instalments: 1, remaining_owner: 'sales_engineer', designated_user_id: null, min_advance_pct: 0 };
const isSA = (u) => !!u && (u.role === 'admin' || u.tier === 'super_admin');

function rules() {
  let v = {};
  try { const r = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(KEY); v = r ? JSON.parse(r.value) || {} : {}; } catch (_) { v = {}; }
  const n = Number(v.completion_instalments);
  const pct = Number(v.min_advance_pct);
  return {
    completion: COMPLETIONS[v.completion] ? v.completion : DEFAULTS.completion,
    completion_instalments: Number.isInteger(n) && n >= 1 && n <= 12 ? n : 1,
    remaining_owner: OWNERS[v.remaining_owner] ? v.remaining_owner : DEFAULTS.remaining_owner,
    designated_user_id: v.designated_user_id ? Number(v.designated_user_id) : null,
    min_advance_pct: Number.isFinite(pct) && pct > 0 && pct <= 100 ? pct : 0,
  };
}

function saveRules(input, user) {
  if (!isSA(user)) return { status: 403, error: 'Only the Super Admin changes the payment hand-over rule' };
  const b = input || {};
  if (!COMPLETIONS[b.completion]) return { status: 400, error: 'Choose when the Sales Engineer\'s responsibility ends: advance, selected instalments or full payment' };
  const n = Number(b.completion_instalments || 1);
  if (b.completion === 'instalments' && !(Number.isInteger(n) && n >= 1 && n <= 12)) return { status: 400, error: 'Number of instalments must be 1 to 12' };
  if (!OWNERS[b.remaining_owner]) return { status: 400, error: 'Choose who follows up the remaining payments' };
  let designated = null;
  if (b.remaining_owner === 'designated') {
    const u = db.prepare('SELECT id, is_active FROM users WHERE id = ?').get(Number(b.designated_user_id));
    if (!u || !u.is_active) return { status: 400, error: 'Choose an active employee for the remaining follow-ups' };
    designated = u.id;
  }
  if (b.completion === 'full' && b.remaining_owner !== 'sales_engineer') return { status: 400, error: 'With "Full payment" nothing remains after hand-over; keep the follow-up with the Sales Engineer' };
  const pct = Number(b.min_advance_pct || 0);
  if (!(Number.isFinite(pct) && pct >= 0 && pct <= 100)) return { status: 400, error: 'Minimum advance must be 0 (off) to 100 %' };
  const before = rules();
  const value = { completion: b.completion, completion_instalments: b.completion === 'instalments' ? n : 1, remaining_owner: b.remaining_owner, designated_user_id: designated, min_advance_pct: pct };
  db.prepare(`INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`).run(KEY, JSON.stringify(value), user.id, Date.now());
  try { require('../routes/audit-log').audit(user.id, 'sales_handover_rule_changed', 'app_settings', KEY, { before, after: value }); } catch (_) { /* best effort */ }
  return { ok: true, rules: rules() };
}

const ruleLabel = (r) => (r.completion === 'instalments' ? `First ${r.completion_instalments} instalment${r.completion_instalments > 1 ? 's' : ''} received` : COMPLETIONS[r.completion]);

/** The people who follow up what remains once the engineer's part is done. */
function remainingOwners(lead, r = rules()) {
  if (!lead) return { ids: [], label: '' };
  if (r.remaining_owner === 'sales_engineer') return { ids: lead.owner_id ? [lead.owner_id] : [], label: 'Sales Engineer' };
  let ids = [];
  if (r.remaining_owner === 'accounts') ids = db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'accounts' ORDER BY id").all().map((u) => u.id);
  else if (r.remaining_owner === 'state_head') {
    const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
    ids = db.prepare("SELECT id, state FROM users WHERE is_active = 1 AND tier = 'state_head'").all().filter((u) => same(u.state, lead.state)).map((u) => u.id);
  } else if (r.remaining_owner === 'designated' && r.designated_user_id) {
    const u = db.prepare('SELECT id FROM users WHERE id = ? AND is_active = 1').get(r.designated_user_id); if (u) ids = [u.id];
  }
  // Never leave money without an owner: no such person active -> the Super Admin.
  let label = OWNERS[r.remaining_owner];
  if (!ids.length) { ids = db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'super_admin'").all().map((u) => u.id); label = 'Super Admin (no one else is active for this)'; }
  return { ids, label };
}

/** Is the engineer's part of this order done? Uses verified money only. */
function status(order, r = rules()) {
  const collections = require('./collections');
  const plan = collections.getPlan(order);
  const sum = collections.summary(order);
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(order.lead_id);
  let completed = false; let reason;
  if (!plan.length) { reason = 'No payment plan yet: an exception is raised and the follow-up stays with the Sales Engineer'; }
  else if (r.completion === 'full') { completed = sum.balance_due <= 0; reason = completed ? 'Full payment received' : `₹${sum.balance_due.toLocaleString('en-IN')} still to be received`; }
  else {
    const need = r.completion === 'advance' ? 1 : Math.min(r.completion_instalments, plan.length);
    const done = plan.slice(0, need).every((i) => i.status === 'paid');
    completed = done || sum.balance_due <= 0;
    reason = completed ? `${ruleLabel(r)}` : `Waiting for ${plan.slice(0, need).filter((i) => i.status !== 'paid').map((i) => i.label).join(', ')}`;
  }
  const owners = completed && sum.balance_due > 0 ? remainingOwners(lead, r) : { ids: lead && lead.owner_id ? [lead.owner_id] : [], label: 'Sales Engineer' };
  return {
    rule: r.completion, rule_label: ruleLabel(r), completed, reason, balance_due: sum.balance_due,
    handed_over: completed && sum.balance_due > 0 && r.remaining_owner !== 'sales_engineer',
    follow_up_owner_ids: owners.ids, follow_up_owner_label: owners.label,
  };
}

/** True when this order's remaining payment follow-up is no longer the engineer's job. */
function handedOver(order) {
  try { return status(order).handed_over; } catch (_) { return false; }
}

/** Remaining payment follow-ups owned by this user after hand-over. */
function remainingFor(user) {
  const r = rules();
  if (r.remaining_owner === 'sales_engineer') return { items: [], rules: r };
  const collections = require('./collections');
  const orders = db.prepare(`SELECT DISTINCT o.* FROM orders o JOIN order_payment_plan p ON p.order_id = o.id`).all();
  const items = [];
  for (const o of orders) {
    const s = status(o, r);
    if (!s.handed_over || !s.follow_up_owner_ids.map(Number).includes(Number(user.id))) continue;
    const lead = db.prepare('SELECT name, company, phone, owner_id FROM leads WHERE id = ?').get(o.lead_id) || {};
    const next = collections.getPlan(o).find((i) => i.status !== 'paid');
    items.push({ order_id: o.id, lead_id: o.lead_id, customer: lead.company ? `${lead.name} · ${lead.company}` : lead.name, balance_due: s.balance_due,
      next_label: next ? next.label : '', next_due: next ? next.effective_due : null, next_status: next ? next.status : '',
      sales_engineer: (db.prepare('SELECT name FROM users WHERE id = ?').get(lead.owner_id) || {}).name || '' });
  }
  return { items, rules: r };
}

/** Minimum advance check for a new or changed payment plan: null when fine, else an error text. */
function advanceProblem(rows, payable) {
  const r = rules();
  if (!r.min_advance_pct || !rows.length || !(payable > 0)) return null;
  const first = rows[0];
  const pct = Math.round((first.amount / payable) * 10000) / 100;
  if (pct + 0.005 < r.min_advance_pct) return `The first instalment (advance) must be at least ${r.min_advance_pct}% of the order (now ${pct}%). This minimum is set by the Super Admin.`;
  return null;
}

module.exports = { KEY, COMPLETIONS, OWNERS, rules, saveRules, status, handedOver, remainingOwners, remainingFor, advanceProblem };
