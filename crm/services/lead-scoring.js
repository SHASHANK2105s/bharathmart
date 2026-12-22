'use strict';
/**
 * Lead scoring (7 Nov 2026, gap analysis). The engine only; the rules are the owner's decision, so it ships OFF with
 * no rules and no thresholds. The Super Admin adds rules in Setup > Lead scoring:
 *   { field, op, value, points }
 *     field source | product | state | city | category   op is | contains   value text
 *     field quotation_value                               op at_least        value rupees (highest quotation on the enquiry)
 *     field customer_replied | has_email                  op is              value true
 *   points -100..100. Bands: score >= hot_at is Hot, >= warm_at is Warm, else Cold (both thresholds needed).
 * The score is worked out when asked (never stored), so a rule change applies to every enquiry at once.
 */
const db = require('../db');

const KEY = 'lead_scoring';
const DEFAULTS = { enabled: false, rules: [], hot_at: null, warm_at: null };
const TEXT_FIELDS = ['source', 'product', 'state', 'city', 'category'];
const FIELDS = [...TEXT_FIELDS, 'quotation_value', 'customer_replied', 'has_email'];
const LABELS = { source: 'Source', product: 'Product', state: 'State', city: 'City', category: 'Category', quotation_value: 'Quotation value', customer_replied: 'Customer replied', has_email: 'Has an e-mail' };
const MAX_RULES = 50;

function getConfig() {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(KEY);
  if (!row) return { ...DEFAULTS, rules: [] };
  try { const v = JSON.parse(row.value); return { ...DEFAULTS, ...v, rules: Array.isArray(v.rules) ? v.rules : [] }; } catch (_) { return { ...DEFAULTS, rules: [] }; }
}

function validate(body) {
  const b = body || {};
  const errors = [];
  const rules = Array.isArray(b.rules) ? b.rules : [];
  if (rules.length > MAX_RULES) errors.push(`Up to ${MAX_RULES} rules.`);
  const clean = rules.slice(0, MAX_RULES).map((r, i) => {
    const n = i + 1;
    const field = String((r && r.field) || '');
    const points = Number(r && r.points);
    if (!FIELDS.includes(field)) { errors.push(`Rule ${n}: choose what to check.`); return null; }
    if (!Number.isInteger(points) || points < -100 || points > 100 || points === 0) errors.push(`Rule ${n}: points must be a whole number from -100 to 100 (not 0).`);
    if (TEXT_FIELDS.includes(field)) {
      const op = r.op === 'contains' ? 'contains' : 'is';
      const value = String(r.value == null ? '' : r.value).trim().slice(0, 80);
      if (!value) errors.push(`Rule ${n}: enter the ${LABELS[field].toLowerCase()} to match.`);
      return { field, op, value, points };
    }
    if (field === 'quotation_value') {
      const value = Number(r.value);
      if (!Number.isFinite(value) || value <= 0) errors.push(`Rule ${n}: enter the quotation value in rupees.`);
      return { field, op: 'at_least', value: Math.round(value), points };
    }
    return { field, op: 'is', value: true, points };
  }).filter(Boolean);
  const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
  const hot = num(b.hot_at); const warm = num(b.warm_at);
  if ((hot === null) !== (warm === null)) errors.push('Set both the Hot and the Warm score, or neither.');
  if (hot !== null && (!Number.isInteger(hot) || !Number.isInteger(warm))) errors.push('The Hot and Warm scores must be whole numbers.');
  if (hot !== null && warm !== null && hot <= warm) errors.push('The Hot score must be higher than the Warm score.');
  const enabled = Boolean(b.enabled);
  if (enabled && (!clean.length || hot === null)) errors.push('To switch scoring on, add at least one rule and set the Hot and Warm scores.');
  return { errors, config: { enabled, rules: clean, hot_at: hot, warm_at: warm } };
}

function saveConfig(body, userId) {
  const { errors, config } = validate(body);
  if (errors.length) { const e = new Error(errors.join(' ')); e.status = 400; throw e; }
  db.prepare(`INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`).run(KEY, JSON.stringify(config), userId, Date.now());
  try { db.prepare('INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(userId, 'lead_scoring_updated', 'setting', KEY, JSON.stringify({ enabled: config.enabled, rules: config.rules.length, hot_at: config.hot_at, warm_at: config.warm_at }), Date.now()); } catch (_) { /* best effort */ }
  return config;
}

const lc = (s) => String(s == null ? '' : s).trim().toLowerCase();
function facts(lead) {
  const quotes = db.prepare('SELECT amount, total_amount FROM quotations WHERE lead_id = ?').all(lead.id);
  const maxQuote = quotes.reduce((m, q) => Math.max(m, Number(q.total_amount) || Number(String(q.amount || '').replace(/[^0-9.]/g, '')) || 0), 0);
  let replied = false;
  try { replied = Boolean(lead.last_customer_response_at) || db.prepare("SELECT 1 FROM lead_activity_events WHERE lead_id = ? AND event_type = 'customer_responded' LIMIT 1").get(lead.id) !== undefined; } catch (_) { replied = Boolean(lead.last_customer_response_at); }
  return { maxQuote, replied, hasEmail: /@/.test(String(lead.email || '')) };
}

/** { enabled, score, band, reasons[] } for one enquiry; band null while scoring is off or not set up. */
function scoreLead(lead, config = getConfig()) {
  if (!config.enabled || !config.rules.length || config.hot_at === null || !lead) return { enabled: false, score: null, band: null, reasons: [] };
  const f = facts(lead);
  let score = 0; const reasons = [];
  for (const r of config.rules) {
    let hit = false;
    if (TEXT_FIELDS.includes(r.field)) { const have = lc(lead[r.field]); hit = r.op === 'contains' ? have.includes(lc(r.value)) : have === lc(r.value); }
    else if (r.field === 'quotation_value') hit = f.maxQuote >= r.value;
    else if (r.field === 'customer_replied') hit = f.replied;
    else if (r.field === 'has_email') hit = f.hasEmail;
    if (hit) {
      score += r.points;
      const what = TEXT_FIELDS.includes(r.field) ? `${LABELS[r.field]} ${r.op === 'contains' ? 'contains' : 'is'} "${r.value}"` : r.field === 'quotation_value' ? `Quotation of ₹${r.value.toLocaleString('en-IN')} or more` : LABELS[r.field];
      reasons.push(`${what}: ${r.points > 0 ? '+' : ''}${r.points}`);
    }
  }
  const band = score >= config.hot_at ? 'hot' : score >= config.warm_at ? 'warm' : 'cold';
  return { enabled: true, score, band, reasons };
}

module.exports = { KEY, DEFAULTS, FIELDS, LABELS, getConfig, validate, saveConfig, scoreLead };
