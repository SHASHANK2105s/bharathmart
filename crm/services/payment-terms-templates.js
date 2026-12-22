/**
 * Approved payment-terms templates (FT-2, decided by project management; reversible).
 * Stored as the Super Admin setting `payment_terms_templates`. NONE are seeded: every percentage
 * comes from management. A template is an ordered list of instalments, each with a label, a
 * percentage and the milestone it falls due on (the payment plan needs a due rule for every
 * instalment - see services/collections.js MILESTONES). Percentages must total exactly 100.
 *
 * 13 Dec 2026 (SE final corrections §2, owner 28 Nov "max 4 instalments"):
 *  - at most MAX_INSTALMENTS (4, the quotation rule in salesman-discount-rule.js) instalments per template;
 *  - an instalment is a percentage, a fixed amount, or "balance" (whatever is left; only the last one);
 *  - it falls due on a milestone or N days after the order (due_days);
 *  - `active` (default on) and `applies` conditions (order value range incl. GST, machine types, states) let the CRM
 *    pick the one template that fits an order by itself (services/payment-plan-auto.js).
 * Templates saved before this change (percentages + milestones, total 100) stay valid unchanged.
 */

const db = require('../db');

const KEY = 'payment_terms_templates';
const MAX_INSTALMENTS = () => require('./salesman-discount-rule').MAX_INSTALMENTS;
const DAY = 24 * 60 * 60 * 1000;

function getTemplates() {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(KEY);
  if (!row) return [];
  try {
    const list = JSON.parse(row.value);
    return Array.isArray(list) ? list.map(normalise) : [];
  } catch (_) { return []; }
}
function normalise(t) {
  const a = t.applies || {};
  return { ...t, active: t.active !== false, applies: { min_value: a.min_value ?? null, max_value: a.max_value ?? null, machine_types: Array.isArray(a.machine_types) ? a.machine_types : [], states: Array.isArray(a.states) ? a.states : [] } };
}

function getTemplate(id) {
  if (id === undefined || id === null || id === '') return null;
  return getTemplates().find((t) => String(t.id) === String(id)) || null;
}

const num = (v) => (v === undefined || v === null || String(v).trim() === '' ? null : Number(v));

/** Validates and normalises a full replacement list. Returns { error } or { templates }. */
function validateTemplates(input, existing = getTemplates()) {
  if (!Array.isArray(input)) return { error: 'templates must be a list' };
  if (input.length > 30) return { error: 'At most 30 payment-terms templates' };
  const { MILESTONES } = require('./collections');
  const MAX = MAX_INSTALMENTS();
  const names = new Set();
  const existingIds = new Set(existing.map((t) => String(t.id)));
  let nextNum = existing.reduce((m, t) => Math.max(m, Number(String(t.id).replace(/\D/g, '')) || 0), 0);
  const out = [];
  for (const [i, raw] of input.entries()) {
    const name = String((raw && raw.name) || '').trim().slice(0, 80);
    if (!name) return { error: `Template ${i + 1}: enter a name` };
    if (names.has(name.toLowerCase())) return { error: `Template "${name}" appears twice` };
    names.add(name.toLowerCase());
    const inst = Array.isArray(raw.instalments) ? raw.instalments : [];
    if (inst.length === 0 || inst.length > MAX) return { error: `Template "${name}": 1 to ${MAX} instalments (owner rule: at most ${MAX})` };
    const rows = [];
    for (const [j, r] of inst.entries()) {
      const where = `Template "${name}", instalment ${j + 1}`;
      const label = String((r && r.label) || '').trim().slice(0, 80);
      if (!label) return { error: `${where}: enter a name (for example "Advance")` };
      const row = { label };
      const isBalance = r.balance === true || r.kind === 'balance';
      const pct = num(r.pct); const amount = num(r.amount);
      if (isBalance) {
        if (j !== inst.length - 1) return { error: `${where}: only the last instalment can be "balance"` };
        row.balance = true;
      } else if (pct !== null && amount === null) {
        if (!Number.isFinite(pct) || pct <= 0 || pct > 100 || Math.round(pct * 100) !== pct * 100) return { error: `${where}: percentage must be above 0, at most 100, up to 2 decimals` };
        row.pct = pct;
      } else if (amount !== null && pct === null) {
        if (!Number.isFinite(amount) || amount <= 0) return { error: `${where}: fixed amount must be greater than zero` };
        row.amount = Math.round(amount * 100) / 100;
      } else return { error: `${where}: enter a percentage, a fixed amount, or make it the balance` };
      const days = num(r.due_days);
      const milestone = String((r && r.milestone) || '');
      if (days !== null && !milestone) {
        if (!Number.isInteger(days) || days < 0 || days > 730) return { error: `${where}: days after the order must be 0 to 730` };
        row.due_days = days;
      } else if (MILESTONES[milestone]) row.milestone = milestone;
      else return { error: `${where}: choose when it falls due: a milestone (${Object.keys(MILESTONES).join(', ')}) or days after the order` };
      rows.push(row);
    }
    const pctTotal = Math.round(rows.reduce((s, r) => s + (r.pct || 0), 0) * 100) / 100;
    const hasBalance = rows.some((r) => r.balance); const hasAmount = rows.some((r) => r.amount);
    if (hasAmount && !hasBalance) return { error: `Template "${name}": fixed amounts need a last "balance" instalment, so the plan always matches the order total` };
    if (!hasBalance && pctTotal !== 100) return { error: `Template "${name}": percentages add up to ${pctTotal}%, they must total exactly 100%` };
    if (hasBalance && pctTotal >= 100) return { error: `Template "${name}": percentages already reach ${pctTotal}%, nothing is left for the balance` };
    const a = raw.applies || {};
    const minV = num(a.min_value); const maxV = num(a.max_value);
    if (minV !== null && !(minV >= 0)) return { error: `Template "${name}": minimum order value must be 0 or more` };
    if (maxV !== null && !(maxV > 0)) return { error: `Template "${name}": maximum order value must be greater than zero` };
    if (minV !== null && maxV !== null && minV > maxV) return { error: `Template "${name}": minimum order value is above the maximum` };
    const list = (v) => (Array.isArray(v) ? v : String(v || '').split(',')).map((x) => String(x).trim()).filter(Boolean).slice(0, 40);
    const keepId = raw.id !== undefined && existingIds.has(String(raw.id)) ? String(raw.id) : `PT-${++nextNum}`;
    out.push({ id: keepId, name, active: raw.active !== false, instalments: rows,
      applies: { min_value: minV, max_value: maxV, machine_types: list(a.machine_types).map((x) => x.toUpperCase()), states: list(a.states) } });
  }
  return { templates: out };
}

const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
/** Does this active template fit the order? ctx = { payable, machine_type, state } */
function fits(t, ctx) {
  if (t.active === false) return false;
  const a = t.applies || {};
  if (a.min_value != null && !(ctx.payable >= a.min_value)) return false;
  if (a.max_value != null && !(ctx.payable <= a.max_value)) return false;
  if (a.machine_types && a.machine_types.length && !a.machine_types.includes(String(ctx.machine_type || '').toUpperCase())) return false;
  if (a.states && a.states.length && !a.states.some((s) => same(s, ctx.state))) return false;
  // fixed amounts larger than the order cannot apply
  const fixed = (t.instalments || []).reduce((s, r) => s + (r.amount || 0), 0);
  const pct = (t.instalments || []).reduce((s, r) => s + (r.pct || 0), 0);
  if (fixed > 0 && fixed + (ctx.payable * pct / 100) >= ctx.payable) return false;
  return true;
}

/** savePlan instalments for this template on an order of `payable` (incl. GST); day-based dues count from `baseTs`. */
function toInstalments(t, payable, baseTs = Date.now()) {
  const rows = t.instalments || [];
  const fixedSum = rows.reduce((s, r) => s + (r.amount || 0) + (r.pct ? Math.round(payable * r.pct) / 100 : 0), 0);
  return rows.map((r) => {
    const due = r.due_days != null ? { due_type: 'date', due_date: baseTs + r.due_days * DAY } : { due_type: 'milestone', milestone: r.milestone };
    if (r.balance) return { label: r.label, amount: Math.round((payable - fixedSum) * 100) / 100, ...due };
    if (r.amount) return { label: r.label, amount: r.amount, ...due };
    return { label: r.label, pct: r.pct, ...due };
  });
}

module.exports = { KEY, getTemplates, getTemplate, validateTemplates, fits, toInstalments, MAX_INSTALMENTS };
