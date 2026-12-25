'use strict';

/**
 * Payment follow-up rules (24 Nov 2026, owner: Accounts panel review + "the controlling things in the Super Admin
 * panel"). One definition of "overdue" for every screen (Accounts, Orders, the Super Admin / State Head Pipeline):
 *
 *   - an order with an instalment plan is overdue when an instalment's date has passed and it is not paid;
 *   - an order without a plan but with its own payment due date is overdue once that date has passed;
 *   - an order with no dates at all is overdue once it is older than `overdue_after_days` (default 7, the Accounts
 *     screen's old fixed rule) - and it is also flagged "no payment dates" so somebody sets them.
 *
 * The Super Admin edits the numbers in Setup (Price list, discounts & payments): overdue_after_days, how many days
 * before an instalment the salesman is reminded, and after how many days late the manager / Super Admin are told
 * (services/collections.js reads the last two; their setting keys are unchanged).
 */
const db = require('../db');

const DAY = 86400000;
const IST = 5.5 * 3600000;
const DEFAULTS = { overdue_after_days: 7, reminder_days_before: 3, escalation_days: [7, 15] };

function read(key) {
  try { const r = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key); return r ? JSON.parse(r.value) : undefined; } catch (_) { return undefined; }
}
function write(key, value) {
  db.prepare(`INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`).run(key, JSON.stringify(value), Date.now());
}

// Read once per order by the lists; kept until the database changes (db/statement-cache.js).
const getRules = () => ({ ...db.memo('payment-rules', readRules) });
function readRules() {
  const o = Number(read('payment_overdue_days'));
  const b = Number(read('collections_reminder_days_before'));
  const e = read('collections_escalation_days');
  return {
    overdue_after_days: Number.isInteger(o) && o >= 0 && o <= 180 ? o : DEFAULTS.overdue_after_days,
    reminder_days_before: Number.isInteger(b) && b >= 0 && b <= 30 ? b : DEFAULTS.reminder_days_before,
    escalation_days: Array.isArray(e) && e.length === 2 && e.every((n) => Number.isInteger(Number(n)) && Number(n) > 0) ? e.map(Number) : DEFAULTS.escalation_days,
  };
}

/** Validates and saves; returns { rules } or { error }. */
function saveRules(input) {
  const b = input || {};
  const o = Number(b.overdue_after_days); const r = Number(b.reminder_days_before);
  const e = Array.isArray(b.escalation_days) ? b.escalation_days.map(Number) : [];
  if (!Number.isInteger(o) || o < 0 || o > 180) return { error: 'Overdue after: 0 to 180 days' };
  if (!Number.isInteger(r) || r < 0 || r > 30) return { error: 'Reminder before an instalment: 0 to 30 days' };
  if (e.length !== 2 || e.some((n) => !Number.isInteger(n) || n < 1 || n > 180)) return { error: 'Escalation: two numbers of days, 1 to 180' };
  if (e[1] <= e[0]) return { error: 'Escalation: the Super Admin step must come after the manager step' };
  write('payment_overdue_days', o); write('collections_reminder_days_before', r); write('collections_escalation_days', e);
  return { rules: getRules() };
}

const ts = (v) => { if (v == null || v === '') return null; const n = Number(v); if (Number.isFinite(n) && n > 0) return n < 1e11 ? n * 1000 : n;
  const t = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? `${v}T00:00:00+05:30` : String(v)); return Number.isFinite(t) ? t : null; };
function istDayStart(t) { const d = new Date(t + IST); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - IST; }

/**
 * Is this order's money overdue, and why. plan = services/collections.js getPlan(order) (instalments with status).
 * Returns { overdue, reason: 'instalment'|'due_date'|'no_dates'|null, days_late, amount, no_dates, due }.
 */
function overdueOf(order, plan, balance, now = Date.now(), rules = getRules()) {
  const none = { overdue: false, reason: null, days_late: 0, amount: 0, no_dates: false, due: null };
  if (!(Number(balance) > 0.5)) return none;
  const today = istDayStart(now);
  const open = (plan || []).filter((i) => i.status !== 'paid');
  if ((plan || []).length) {
    const late = open.filter((i) => i.status === 'overdue');
    const next = open[0] || null;
    if (!late.length) return { ...none, due: next ? next.effective_due || null : null };
    return { overdue: true, reason: 'instalment', days_late: late.reduce((m, i) => Math.max(m, i.days_overdue || 0), 0),
      amount: Math.round(late.reduce((s, i) => s + (Number(i.remaining) || 0), 0) * 100) / 100, no_dates: false, due: late[0].effective_due || null };
  }
  const due = ts(order.payment_due_date);
  if (due) {
    const late = due < today;
    return { overdue: late, reason: late ? 'due_date' : null, days_late: late ? Math.floor((today - istDayStart(due)) / DAY) : 0, amount: late ? Number(balance) : 0, no_dates: false, due };
  }
  const since = ts(order.order_date) || ts(order.created_at);
  const days = since ? Math.floor((now - since) / DAY) : 0;
  const late = days >= rules.overdue_after_days;
  return { overdue: late, reason: late ? 'no_dates' : null, days_late: late ? days - rules.overdue_after_days : 0, amount: late ? Number(balance) : 0, no_dates: true, due: since ? since + rules.overdue_after_days * DAY : null };
}

module.exports = { getRules, saveRules, overdueOf, DEFAULTS };
