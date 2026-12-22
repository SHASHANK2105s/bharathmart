'use strict';
/**
 * Automatic payment plan and Sales Engineer hand-over (13 Dec 2026, SE final corrections §2 / audit defect D1:
 * "hand-over fails without a payment plan").
 *
 * Payment plan - nobody types it twice:
 *   1. the quotation's own arrangement is carried to the order (salesman-discount-rule.planToOrder);
 *   2. otherwise, when exactly ONE active Super Admin template fits the order (value, machine type, state), it is
 *      applied by itself;
 *   3. otherwise an exception is opened and the Sales Engineer is told once (Super Admin too when no template exists
 *      or none fits). When several templates fit, the Sales Engineer chooses one (chooseTemplate).
 * An order cannot be confirmed without a plan (routes/orders.js); the PO and the order stay as they are meanwhile.
 * The plan is stored on the order (order_payment_plan), so later template edits never change it.
 * Orders that existed before this change are NOT planned or notified automatically: they are listed for the Super
 * Admin / Accounts, who correct them with a mandatory reason (reconcile) - every step is audited.
 *
 * Hand-over - the Super Admin rule in services/sales-handover.js decides WHEN the engineer's part ends (default: full
 * payment; an advance alone never ends it unless the Super Admin chose that). The moment it ends (verified money only)
 * the hand-over is written once to sales_handover_log, the new follow-up owners and the engineer are told once, and it
 * is audited. Never ownerless: sales-handover.remainingOwners falls back to the Super Admin.
 * Production release, dispatch clearance and this hand-over stay separate decisions.
 */
const db = require('../db');
const { audit } = require('../routes/audit-log');

const SINCE_KEY = 'payment_plan_auto_since';
const SYSTEM = { id: null, name: 'CRM automation' };
const REASONS = {
  NO_TEMPLATES: 'No payment terms are set up yet and the quotation had no payment plan',
  NO_MATCH: 'None of the payment terms templates fits this order',
  CHOOSE: 'More than one payment terms template fits this order: the Sales Engineer chooses',
  PLAN_INVALID: 'The payment plan could not be made automatically',
};
const isSA = (u) => !!u && (u.role === 'admin' || u.tier === 'super_admin');
const canReconcile = (u) => isSA(u) || (u && u.tier === 'accounts');

let ready = false;
function ensureSchema() {
  if (ready) return;
  require('./collections').ensureSchema();
  db.exec(`CREATE TABLE IF NOT EXISTS payment_plan_exceptions (
    order_id TEXT PRIMARY KEY,
    reason_code TEXT NOT NULL,
    reason TEXT NOT NULL,
    candidates TEXT,
    status TEXT NOT NULL DEFAULT 'open',
    opened_at INTEGER NOT NULL,
    resolved_at INTEGER,
    resolved_by INTEGER,
    resolution TEXT
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS sales_handover_log (
    order_id TEXT PRIMARY KEY,
    rule TEXT NOT NULL,
    from_user INTEGER,
    to_label TEXT,
    to_ids TEXT,
    balance_at REAL,
    notified INTEGER NOT NULL DEFAULT 1,
    handed_at INTEGER NOT NULL
  )`);
  // Orders older than this moment are the "old orders" of §2 (reconciliation, no automatic notices).
  db.prepare('INSERT OR IGNORE INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)').run(SINCE_KEY, String(Date.now()), Date.now());
  ready = true;
}
function since() {
  ensureSchema();
  const r = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(SINCE_KEY);
  return Number(r && r.value) || 0;
}

const orderById = (id) => db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
const hasPlan = (orderId) => db.prepare('SELECT COUNT(*) n FROM order_payment_plan WHERE order_id = ?').get(orderId).n > 0;
const orderTime = (o) => Number(o.order_date) || Number(o.created_at) || 0;
const isLegacy = (o) => orderTime(o) > 0 && orderTime(o) < since();

function context(order) {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(order.lead_id) || {};
  let machine = '';
  try { machine = (require('./machine-type').attach([lead])[0] || {}).machine_type || ''; } catch (_) { machine = ''; }
  const payable = Math.round((require('./order-balance').orderPayable(order) || 0) * 100) / 100;
  return { lead, payable, machine_type: machine, state: lead.state || '' };
}

/** Templates that fit this order, each with the amounts it would give. */
function candidatesFor(order) {
  const ptt = require('./payment-terms-templates');
  const ctx = context(order);
  return ptt.getTemplates().filter((t) => ptt.fits(t, ctx)).map((t) => ({
    id: t.id, name: t.name,
    instalments: ptt.toInstalments(t, ctx.payable, orderTime(order) || Date.now()).map((i) => ({
      label: i.label, amount: i.amount != null ? i.amount : Math.round(ctx.payable * i.pct) / 100, pct: i.pct || null,
      due: i.due_type === 'milestone' ? require('./collections').MILESTONES[i.milestone].label : new Date(i.due_date).toISOString().slice(0, 10) })),
  }));
}

function notify(type, userIds, order, lead, title, message, key) {
  try {
    const { insertNotification } = require('../routes/notifications');
    for (const uid of [...new Set(userIds.filter(Boolean).map(Number))]) {
      insertNotification(type, 0, { entity_id: `${order.id}:${key}:${uid}`, lead_id: order.lead_id, user_id: uid, due_at: null, title, message });
    }
  } catch (_) { /* notices are best effort, the exception row stays */ }
}
const superAdmins = () => db.prepare("SELECT id FROM users WHERE is_active = 1 AND (tier = 'super_admin' OR role = 'admin')").all().map((u) => u.id);

/** Opens (or refreshes) the exception for an order. Notifies only the first time. */
function openException(order, code, detail, candidates, { quiet = false } = {}) {
  ensureSchema();
  const reason = detail ? `${REASONS[code] || code}: ${detail}` : (REASONS[code] || code);
  const cand = JSON.stringify((candidates || []).map((c) => ({ id: c.id, name: c.name })));
  const prev = db.prepare('SELECT * FROM payment_plan_exceptions WHERE order_id = ?').get(order.id);
  if (prev && prev.status === 'open') {
    db.prepare('UPDATE payment_plan_exceptions SET reason_code = ?, reason = ?, candidates = ? WHERE order_id = ?').run(code, reason, cand, order.id);
    return { opened: false, reason_code: code, reason };
  }
  db.prepare(`INSERT INTO payment_plan_exceptions (order_id, reason_code, reason, candidates, status, opened_at) VALUES (?,?,?,?, 'open', ?)
    ON CONFLICT(order_id) DO UPDATE SET reason_code = excluded.reason_code, reason = excluded.reason, candidates = excluded.candidates,
      status = 'open', opened_at = excluded.opened_at, resolved_at = NULL, resolved_by = NULL, resolution = NULL`).run(order.id, code, reason, cand, Date.now());
  audit(null, 'payment_plan_exception_opened', 'order', order.id, { reason_code: code, reason, candidates: JSON.parse(cand) });
  if (!quiet) {
    const lead = db.prepare('SELECT id, name, company, owner_id FROM leads WHERE id = ?').get(order.lead_id) || {};
    const who = lead.company ? `${lead.name} · ${lead.company}` : (lead.name || order.lead_id);
    const msg = code === 'CHOOSE'
      ? `Order ${order.id} (${who}) needs a payment plan before it can be confirmed. Choose one of the ${candidates.length} payment terms that fit it.`
      : `Order ${order.id} (${who}) needs a payment plan before it can be confirmed. ${reason}.`;
    notify('payment_plan_needed', [lead.owner_id], order, lead, `Payment plan needed: ${order.id}`, msg, 'plan-needed');
    if (code !== 'CHOOSE') notify('payment_plan_needed', superAdmins(), order, lead, `Payment terms missing for ${order.id}`,
      `${msg} Add or adjust the payment terms templates (Payments setup), or the Sales Engineer / Accounts enters the plan by hand.`, 'plan-needed-sa');
  }
  return { opened: true, reason_code: code, reason };
}

function resolveException(orderId, user, resolution) {
  ensureSchema();
  const r = db.prepare("UPDATE payment_plan_exceptions SET status = 'resolved', resolved_at = ?, resolved_by = ?, resolution = ? WHERE order_id = ? AND status = 'open'")
    .run(Date.now(), user && user.id ? user.id : null, String(resolution || '').slice(0, 200), orderId);
  if (r.changes) audit(user && user.id ? user.id : null, 'payment_plan_exception_resolved', 'order', orderId, { resolution });
  return r.changes > 0;
}

/**
 * Gives the order a plan without anyone typing it, or opens the exception. Never changes an existing plan.
 * Returns { status: 'has_plan' | 'created' | 'exception', source?, reason_code?, reason? }.
 */
function autoPlan(orderId, user, { quiet = false } = {}) {
  ensureSchema();
  const order = orderById(orderId);
  if (!order) return { status: 'missing' };
  if (hasPlan(order.id)) { resolveException(order.id, user, 'plan exists'); return { status: 'has_plan' }; }
  const actor = user && user.id ? user : SYSTEM;
  // 1. the quotation's arrangement
  const sdr = require('./salesman-discount-rule');
  const q = order.quote_id ? db.prepare('SELECT * FROM quotations WHERE id = ?').get(order.quote_id) : null;
  if (q && sdr.planOf(q)) {
    const r = sdr.planToOrder(q, order.id, actor);
    if (r && r.status === 200) {
      audit(actor.id, 'payment_plan_auto', 'order', order.id, { source: 'quotation', quote_id: q.id });
      resolveException(order.id, actor, `carried from quotation ${q.id}`);
      return { status: 'created', source: 'quotation' };
    }
    return { status: 'exception', ...openException(order, 'PLAN_INVALID', (r && r.body && r.body.error) || `quotation ${q.id} plan could not be applied`, [], { quiet }) };
  }
  // 2. exactly one fitting template
  const ptt = require('./payment-terms-templates');
  const all = ptt.getTemplates().filter((t) => t.active !== false);
  if (!all.length) return { status: 'exception', ...openException(order, 'NO_TEMPLATES', '', [], { quiet }) };
  const fit = candidatesFor(order);
  if (!fit.length) return { status: 'exception', ...openException(order, 'NO_MATCH', '', [], { quiet }) };
  if (fit.length > 1) return { status: 'exception', ...openException(order, 'CHOOSE', '', fit, { quiet }) };
  const r = applyTemplate(order, ptt.getTemplate(fit[0].id), actor, 'payment_plan_auto', { source: 'template' });
  if (r.status !== 200 && r.status !== 201) return { status: 'exception', ...openException(order, 'PLAN_INVALID', r.body && r.body.error, [], { quiet }) };
  return { status: 'created', source: 'template', template: { id: fit[0].id, name: fit[0].name } };
}

function applyTemplate(order, template, user, action, extra = {}, saveOpts = {}) {
  const collections = require('./collections');
  const ctx = context(order);
  const r = collections.savePlan(order, { instalments: require('./payment-terms-templates').toInstalments(template, ctx.payable, orderTime(order) || Date.now()), reason: extra.reason }, user, saveOpts);
  if (r.status !== 200) return r;
  audit(user.id, action, 'order', order.id, { ...extra, template_id: template.id, template_name: template.name });
  resolveException(order.id, user, `template ${template.name}`);
  return { status: 201, body: { created: true, template: { id: template.id, name: template.name }, ...r.body } };
}

/** The Sales Engineer (or a manager) picks one of the templates that fit. Route checks who may manage the order. */
function chooseTemplate(orderId, templateId, user) {
  ensureSchema();
  const order = orderById(orderId);
  if (!order) return { status: 404, body: { error: 'Order not found' } };
  if (hasPlan(order.id)) return { status: 409, body: { error: 'This order already has a payment plan', code: 'PLAN_EXISTS' } };
  const t = require('./payment-terms-templates').getTemplate(templateId);
  if (!t || t.active === false) return { status: 404, body: { error: 'Payment terms template not found or switched off' } };
  if (!candidatesFor(order).some((c) => c.id === t.id)) return { status: 400, body: { error: 'This template does not apply to this order (value, machine type or state)', code: 'TEMPLATE_NOT_APPLICABLE' } };
  return applyTemplate(order, t, user, 'payment_plan_from_template', { source: 'chosen' });
}

/** Old orders (or any order) without a plan: Super Admin / Accounts correct it with a reason. */
function reconcile(orderId, input, user) {
  ensureSchema();
  if (!canReconcile(user)) return { status: 403, body: { error: 'Only the Super Admin or Accounts corrects an order without a payment plan' } };
  const order = orderById(orderId);
  if (!order) return { status: 404, body: { error: 'Order not found' } };
  if (hasPlan(order.id)) return { status: 409, body: { error: 'This order already has a payment plan', code: 'PLAN_EXISTS' } };
  const reason = String((input && input.reason) || '').trim();
  if (reason.length < 10) return { status: 400, body: { error: 'Give the reason for this correction (at least 10 characters)', code: 'REASON_REQUIRED' } };
  // Old orders were agreed before the minimum-advance rule; the correction records what was actually agreed.
  const opts = { skipMinAdvance: true };
  let r;
  if (input.template_id) {
    const t = require('./payment-terms-templates').getTemplate(input.template_id);
    if (!t) return { status: 404, body: { error: 'Payment terms template not found' } };
    r = applyTemplate(order, t, user, 'payment_plan_reconciled', { reason, source: 'template' }, opts);
  } else {
    const saved = require('./collections').savePlan(order, { instalments: input.instalments, reason }, user, opts);
    if (saved.status !== 200) return saved;
    audit(user.id, 'payment_plan_reconciled', 'order', order.id, { reason, source: 'manual', legacy: isLegacy(order) });
    resolveException(order.id, user, 'reconciled');
    r = { status: 201, body: { created: true, ...saved.body } };
  }
  return r;
}

/** Writes the hand-over once, tells the receivers and the engineer once. Safe to call any number of times. */
function evaluateHandover(orderId, actor, { quiet = false } = {}) {
  ensureSchema();
  const order = orderById(orderId);
  if (!order || !hasPlan(order.id)) return null;
  const sh = require('./sales-handover');
  const s = sh.status(order);
  if (!s.handed_over) return null;
  const lead = db.prepare('SELECT id, name, company, owner_id FROM leads WHERE id = ?').get(order.lead_id) || {};
  const ins = db.prepare(`INSERT OR IGNORE INTO sales_handover_log (order_id, rule, from_user, to_label, to_ids, balance_at, notified, handed_at)
    VALUES (?,?,?,?,?,?,?,?)`).run(order.id, s.rule, lead.owner_id || null, s.follow_up_owner_label, JSON.stringify(s.follow_up_owner_ids), s.balance_due, quiet ? 0 : 1, Date.now());
  if (!ins.changes) return { already: true };
  audit(actor && actor.id ? actor.id : null, 'sales_handover_done', 'order', order.id,
    { rule: s.rule_label, from_user: lead.owner_id || null, to: s.follow_up_owner_label, to_ids: s.follow_up_owner_ids, balance_due: s.balance_due, notified: !quiet });
  if (!quiet) {
    const who = lead.company ? `${lead.name} · ${lead.company}` : (lead.name || order.lead_id);
    const bal = `₹${Number(s.balance_due).toLocaleString('en-IN')}`;
    notify('sales_handover_done', s.follow_up_owner_ids, order, lead, `Payment follow-up handed to you: ${order.id}`,
      `${s.rule_label} on order ${order.id} (${who}). You now follow up the remaining ${bal}.`, 'handover-to');
    notify('sales_handover_done', [lead.owner_id], order, lead, `Your part is complete: ${order.id}`,
      `${s.rule_label} on order ${order.id} (${who}). The remaining ${bal} is now followed up by ${s.follow_up_owner_label}.`, 'handover-from');
  }
  return { handed_over: true, to: s.follow_up_owner_label };
}

function handoverHistory(orderId) {
  ensureSchema();
  const row = db.prepare('SELECT * FROM sales_handover_log WHERE order_id = ?').get(orderId);
  const events = db.prepare(`SELECT a.action, a.created_at, a.details, u.name AS by_name FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
    WHERE a.entity_type = 'order' AND a.entity_id = ? AND a.action IN ('payment_plan_created','payment_plan_changed','payment_plan_auto','payment_plan_from_template',
      'payment_plan_reconciled','payment_plan_exception_opened','payment_plan_exception_resolved','sales_handover_done') ORDER BY a.created_at, a.id`).all(orderId);
  return { handover: row ? { ...row, to_ids: JSON.parse(row.to_ids || '[]') } : null, events };
}

/** Orders still without a plan: open exceptions and old orders waiting for correction. */
function noPlanOrders() {
  ensureSchema();
  const rows = db.prepare(`SELECT o.*, l.name AS lead_name, l.company, l.state, l.owner_id, u.name AS owner_name, e.status AS exc_status, e.reason AS exc_reason, e.reason_code
    FROM orders o LEFT JOIN leads l ON l.id = o.lead_id LEFT JOIN users u ON u.id = l.owner_id LEFT JOIN payment_plan_exceptions e ON e.order_id = o.id
    WHERE NOT EXISTS (SELECT 1 FROM order_payment_plan p WHERE p.order_id = o.id) ORDER BY o.order_date DESC LIMIT 500`).all();
  const collections = require('./collections');
  return rows.map((o) => {
    const sum = collections.summary(o);
    return { order_id: o.id, lead_id: o.lead_id, customer: o.company ? `${o.lead_name} · ${o.company}` : o.lead_name, state: o.state, sales_engineer: o.owner_name || '',
      order_date: o.order_date, legacy: isLegacy(o), confirmed: o.confirmation_status === 'confirmed', payable: sum.payable, paid: sum.received,
      exception: o.exc_status === 'open' ? { reason_code: o.reason_code, reason: o.exc_reason } : null };
  });
}

/** Open exceptions this user should act on (lead owner), with the templates that fit. */
function planNeeded(user) {
  ensureSchema();
  const rows = db.prepare(`SELECT e.*, o.lead_id, l.name AS lead_name, l.company, l.owner_id FROM payment_plan_exceptions e
    JOIN orders o ON o.id = e.order_id LEFT JOIN leads l ON l.id = o.lead_id WHERE e.status = 'open' ORDER BY e.opened_at`).all();
  const mine = isSA(user) ? rows : rows.filter((r) => Number(r.owner_id) === Number(user.id));
  return mine.filter((r) => !hasPlan(r.order_id)).map((r) => {
    const order = orderById(r.order_id);
    return { order_id: r.order_id, lead_id: r.lead_id, customer: r.company ? `${r.lead_name} · ${r.company}` : r.lead_name, reason_code: r.reason_code, reason: r.reason,
      opened_at: r.opened_at, payable: context(order).payable, candidates: candidatesFor(order) };
  });
}

/** Hourly (end of runCollectionsSweep): plans for new orders, hand-overs for all; old orders stay quiet. */
function sweep() {
  ensureSchema();
  const out = { planned: 0, exceptions: 0, handovers: 0 };
  const start = since();
  for (const o of db.prepare(`SELECT o.id, o.order_date FROM orders o WHERE NOT EXISTS (SELECT 1 FROM order_payment_plan p WHERE p.order_id = o.id)
    AND NOT EXISTS (SELECT 1 FROM payment_plan_exceptions e WHERE e.order_id = o.id AND e.status = 'open')`).all()) {
    if (!(Number(o.order_date) >= start)) continue; // old order: reconciliation list only
    const r = autoPlan(o.id, SYSTEM);
    if (r.status === 'created') out.planned++; else if (r.status === 'exception') out.exceptions++;
  }
  for (const o of db.prepare(`SELECT DISTINCT o.id FROM orders o JOIN order_payment_plan p ON p.order_id = o.id
    WHERE NOT EXISTS (SELECT 1 FROM sales_handover_log h WHERE h.order_id = o.id)`).all()) {
    // A hand-over whose last verified payment came before this feature is logged without notices (no flood).
    const last = db.prepare('SELECT MAX(created_at) t FROM order_payments WHERE order_id = ?').get(o.id).t || 0;
    const r = evaluateHandover(o.id, SYSTEM, { quiet: last < start });
    if (r && r.handed_over) out.handovers++;
  }
  return out;
}

module.exports = { ensureSchema, autoPlan, chooseTemplate, reconcile, evaluateHandover, handoverHistory, noPlanOrders, planNeeded, candidatesFor,
  resolveException, openException, sweep, canReconcile, SINCE_KEY };
