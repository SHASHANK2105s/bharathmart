'use strict';

/**
 * AMC payment coordination (spec 2.11, 21 Dec 2026). Reuses the 2.10 service payment pattern
 * (services/service-support.js clearances): the money and the maintenance work are two separate tracks.
 *
 *  - Each active AMC with a value gets its instalments from its billing terms (yearly in advance = 1,
 *    half-yearly = 2, quarterly = 4), due from the contract start. No double entry: nobody types them.
 *  - Accounts (accounts_payments right) confirms each instalment as received (with a receipt / bank reference)
 *    or not received yet (with a note). The AMC Coordinator of the state sees the status, read-only.
 *  - Reminders, once each: on the due date to Accounts and the state's AMC Coordinator; after
 *    payment_escalate_days unpaid to the state's Service Manager and the Super Admin.
 *  - payment_holds_pm (Super Admin, default off): when on, an engineer cannot start a maintenance visit of a contract
 *    whose approved terms say "payment before the visit" (amc.payment_before_visit) and
 *    has an instalment past due and not confirmed by Accounts.
 *
 * New table: amc_payments. Settings live in the AMC Coordinator rules (services/amc-coordinator-ext.js).
 */
const db = require('../db');
const core = require('./service-ops-core');

const { num, txt, fail, same, isSA, istDay, today, can, audit, names } = core;
const PERIODS = { yearly_advance: 1, half_yearly: 2, quarterly: 4 };
const STATUS = { due: 'Waiting for Accounts', received: 'Received (checked by Accounts)', not_received: 'Not received yet' };

let ready = false;
function ensure() {
  if (ready) return;
  // The contract terms columns are added on first use by routes/amc.js (ensureAmcTerms); a fresh database may not have them yet.
  const cols = db.prepare('PRAGMA table_info(amc)').all().map((c) => c.name);
  [['amc_value', 'REAL'], ['coverage', 'TEXT'], ['billing', 'TEXT'], ['payment_before_visit', 'INTEGER NOT NULL DEFAULT 0']].forEach(([c, t]) => { if (!cols.includes(c)) db.exec(`ALTER TABLE amc ADD COLUMN ${c} ${t}`); });
  db.exec(`CREATE TABLE IF NOT EXISTS amc_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT, amc_id TEXT NOT NULL, period_no INTEGER NOT NULL, periods INTEGER NOT NULL,
    due_date TEXT NOT NULL, amount REAL NOT NULL, status TEXT NOT NULL DEFAULT 'due', reference TEXT, note TEXT,
    decided_by INTEGER, decided_at INTEGER, created_at INTEGER NOT NULL, UNIQUE(amc_id, period_no))`);
  if (!db.prepare('PRAGMA table_info(amc_payments)').all().some((c) => c.name === 'invoice_id')) db.exec('ALTER TABLE amc_payments ADD COLUMN invoice_id INTEGER');
  db.exec('CREATE INDEX IF NOT EXISTS idx_amc_payments_due ON amc_payments(status, due_date)');
  ready = true;
}
const rules = () => { try { return require('./amc-coordinator-ext').getRules(); } catch (_) { return {}; } };
const addMonths = (ms, m) => { const d = new Date(ms + 5.5 * 3600000); d.setUTCMonth(d.getUTCMonth() + m); return d.toISOString().slice(0, 10); };

/** Creates the missing instalments of active contracts; an unpaid instalment follows a changed contract value. */
function sync() {
  ensure();
  const rows = db.prepare("SELECT id, start_date, amc_value, billing FROM amc WHERE status = 'active' AND amc_value > 0 AND start_date IS NOT NULL").all();
  const ins = db.prepare('INSERT OR IGNORE INTO amc_payments (amc_id, period_no, periods, due_date, amount, created_at) VALUES (?,?,?,?,?,?)');
  const upd = db.prepare("UPDATE amc_payments SET amount = ? WHERE amc_id = ? AND period_no = ? AND status != 'received' AND amount != ?");
  const now = Date.now();
  db.transaction(() => rows.forEach((a) => {
    const n = PERIODS[a.billing] || 1; const amount = Math.round((num(a.amc_value) / n) * 100) / 100;
    for (let k = 0; k < n; k++) { ins.run(a.id, k + 1, n, addMonths(Number(a.start_date), (12 / n) * k), amount, now); upd.run(amount, a.id, k + 1, amount); }
  }))();
}

function contractOf(amcId) {
  return db.prepare('SELECT a.id, a.status AS contract_status, a.billing, l.company, l.name, l.state, l.id AS lead_id FROM amc a LEFT JOIN leads l ON l.id = a.lead_id WHERE a.id = ?').get(amcId) || {};
}
const accountsIds = () => { const ids = db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'accounts'").all().map((u) => u.id); return ids.length ? ids : superAdmins(); };
const superAdmins = () => db.prepare("SELECT id FROM users WHERE is_active = 1 AND (tier = 'super_admin' OR role = 'admin')").all().map((u) => u.id);
const amcCoordinators = (state) => core.coordinatorsFor(state, 'amc_coordinator');

const invoiceOf = (p) => { try { return db.prepare("SELECT id, invoice_no, total, status FROM invoices WHERE source = ? ORDER BY id DESC LIMIT 1").get(`amc:${p.id}`) || null; } catch (_) { return null; } };
function view(p, nm) {
  const c = contractOf(p.amc_id); const t = today(); const inv = invoiceOf(p);
  const late = p.status !== 'received' && p.due_date <= t;
  return { id: p.id, contract: p.amc_id, customer: c.company || c.name || null, state: c.state || null, instalment: `${p.period_no} of ${p.periods}`,
    due_date: p.due_date, amount: p.amount, status: p.status, status_label: STATUS[p.status] || p.status, past_due: late,
    days_past_due: late ? Math.max(0, Math.round((Date.parse(`${t}T00:00:00Z`) - Date.parse(`${p.due_date}T00:00:00Z`)) / 86400000)) : 0,
    reference: p.reference, note: p.note, decided_by: nm.get(Number(p.decided_by)) || null, decided_at: p.decided_at,
    invoice: inv && inv.status === 'issued' ? { id: inv.id, no: inv.invoice_no, total: inv.total } : null };
}
const mayClear = (u) => isSA(u) || (!!u && u.tier === 'accounts');
const clearRight = (u) => isSA(u) || can(u, 'accounts_payments', 'E') || can(u, 'accounts_payments', 'A');
const inScope = (u, state) => isSA(u) || u.tier === 'accounts' || u.access_scope === 'all_india' || same(u.state, state);

/** Accounts queue (all states) or the AMC Coordinator's read-only view (own state). */
function list(user, q = {}) {
  const coord = user && user.tier === 'amc_coordinator';
  if (!mayClear(user) && !coord) fail(403, 'AMC payments are seen by Accounts, the AMC Coordinator and the Super Admin');
  if (mayClear(user) && !isSA(user) && !can(user, 'accounts_payments', 'V')) fail(403, 'Your role needs the Accounts right', { module: 'accounts_payments' });
  if (coord && !can(user, 'amc_management', 'V')) fail(403, 'Your role needs the AMC right', { module: 'amc_management' });
  sync();
  const nm = names(); const t = today();
  let all = db.prepare('SELECT * FROM amc_payments ORDER BY due_date, id').all().map((p) => view(p, nm)).filter((p) => inScope(user, p.state));
  if (q.amc_id) all = all.filter((p) => p.contract === q.amc_id);
  const open = all.filter((p) => p.status !== 'received');
  const pick = q.status === 'all' ? all : q.status === 'received' ? all.filter((p) => p.status === 'received') : open.filter((p) => q.status === 'upcoming' || p.due_date <= t);
  let canInvoice = false; try { canInvoice = !coord && require('./finance-panel').has(user, 'create_invoices'); } catch (_) { canInvoice = false; }
  let last = null; try { last = db.prepare("SELECT hsn_sac, gst_pct FROM invoices WHERE source LIKE 'amc:%' AND status = 'issued' ORDER BY id DESC LIMIT 1").get() || null; } catch (_) { last = null; }
  return { rows: pick, counts: { past_due: open.filter((p) => p.due_date <= t).length, upcoming: open.filter((p) => p.due_date > t).length, received: all.length - open.length },
    can_decide: !coord && clearRight(user), can_invoice: canInvoice, last_invoice_terms: canInvoice ? last : null, holds_pm: Number(rules().payment_holds_pm) === 1 };
}

function decide(user, id, body = {}) {
  ensure();
  if (!mayClear(user)) fail(403, 'AMC payments are confirmed by Accounts');
  if (!clearRight(user)) fail(403, 'Confirming a payment needs the Accounts Edit right', { module: 'accounts_payments' });
  const p = db.prepare('SELECT * FROM amc_payments WHERE id = ?').get(Number(id)); if (!p) fail(404, 'AMC payment not found');
  if (p.status === 'received') fail(409, 'This payment is already confirmed');
  const action = ['received', 'not_received'].includes(body.action) ? body.action : null; if (!action) fail(400, 'Choose payment received or not received');
  const reference = txt(body.reference, 120); const note = txt(body.note, 500);
  if (action === 'received' && reference.length < 3) fail(400, 'Give the receipt or bank reference');
  if (action === 'not_received' && note.length < 5) fail(400, 'Write what is missing');
  if (action === 'received') { const used = referenceUsed(reference, p.id); if (used) fail(409, `This reference is already recorded (${used}). A payment is entered once.`, { code: 'DUPLICATE_REFERENCE' }); }
  db.prepare('UPDATE amc_payments SET status = ?, reference = ?, note = ?, decided_by = ?, decided_at = ? WHERE id = ?').run(action, reference || null, note || null, user.id, Date.now(), p.id);
  audit(user.id, `amc_payment_${action}`, 'amc', p.amc_id, { payment: p.id, instalment: p.period_no, amount: p.amount, reference: reference || null, note: note || null });
  const c = contractOf(p.amc_id);
  core.ring(amcCoordinators(c.state), `amcpaid:${p.id}:${action}`, action === 'received' ? `AMC payment received: ${p.amc_id}` : `AMC payment not received yet: ${p.amc_id}`,
    `${c.company || c.name || 'Customer'}, instalment ${p.period_no} of ${p.periods}. ${action === 'received' ? 'Accounts confirmed the payment.' : note}`.slice(0, 240), c.lead_id);
  return { ok: true, status: action };
}

/** A bank / receipt reference already used by another payment anywhere in Accounts (a payment is entered once). */
function referenceUsed(ref, selfId) {
  const r = String(ref || '').trim().toLowerCase(); if (!r) return null;
  const checks = [["SELECT 'receipt ' || receipt_no AS k FROM fin_receipts WHERE LOWER(reference) = ? AND status != 'rejected'", [r]],
    ["SELECT 'payment report ' || id AS k FROM payment_reports WHERE LOWER(reference_number) = ? AND status != 'rejected'", [r]],
    ["SELECT 'order payment ' || id AS k FROM order_payments WHERE LOWER(reference_number) = ?", [r]],
    ["SELECT 'AMC payment ' || amc_id || ' #' || period_no AS k FROM amc_payments WHERE LOWER(reference) = ? AND id != ? AND status = 'received'", [r, Number(selfId)]]];
  for (const [sql, args] of checks) { try { const hit = db.prepare(sql).get(...args); if (hit) return hit.k; } catch (_) { /* table not there yet */ } }
  return null;
}
const row = (id) => { ensure(); return db.prepare('SELECT * FROM amc_payments WHERE id = ?').get(Number(id)) || null; };

/** Reminder and escalation sweep (AMC reminder job). Each notice goes out once per instalment and step. */
function sweep() {
  sync();
  const t = today(); const esc = Math.max(1, Number(rules().payment_escalate_days) || 15);
  let sent = 0;
  db.prepare("SELECT * FROM amc_payments WHERE status != 'received' AND due_date <= ?").all(t).forEach((p) => {
    const c = contractOf(p.amc_id); if (c.contract_status !== 'active' && c.contract_status !== 'expired') return;
    const who = c.company || c.name || 'Customer';
    const days = Math.round((Date.parse(`${t}T00:00:00Z`) - Date.parse(`${p.due_date}T00:00:00Z`)) / 86400000);
    sent += core.ringOnce([...accountsIds(), ...amcCoordinators(c.state)], `amcpay:${p.id}:due`, `AMC payment due: ${p.amc_id}`,
      `${who}, instalment ${p.period_no} of ${p.periods}, ₹${Math.round(num(p.amount)).toLocaleString('en-IN')} due on ${p.due_date}. Accounts confirms it when received; the coordinator follows up with the customer.`, c.lead_id);
    if (days >= esc) sent += core.ringOnce([...core.managersFor(c.state), ...superAdmins()], `amcpay:${p.id}:esc`, `AMC payment ${days} days overdue: ${p.amc_id}`,
      `${who}, instalment ${p.period_no} of ${p.periods}, ₹${Math.round(num(p.amount)).toLocaleString('en-IN')} was due on ${p.due_date} and Accounts has not confirmed it.`, c.lead_id);
  });
  return sent;
}

/** Why a maintenance visit cannot start: only when the Super Admin turned payment_holds_pm on. */
function visitHold(amcId) {
  if (!amcId || Number(rules().payment_holds_pm) !== 1) return null;
  sync();
  // 21 Dec 2026 (owner decision 2.11-2): only a contract whose approved terms say "payment before the visit" is held.
  if (!(db.prepare('SELECT payment_before_visit FROM amc WHERE id = ?').get(amcId) || {}).payment_before_visit) return null;
  const p = db.prepare("SELECT period_no, periods, due_date FROM amc_payments WHERE amc_id = ? AND status != 'received' AND due_date <= ? ORDER BY due_date LIMIT 1").get(amcId, today());
  return p ? `AMC instalment ${p.period_no} of ${p.periods} (due ${p.due_date}) is not confirmed by Accounts, and the Super Admin set unpaid AMC to hold maintenance visits` : null;
}

/** Short status for the contract detail. */
function summaryFor(amcId) {
  try {
    sync(); const t = today();
    const rows = db.prepare('SELECT * FROM amc_payments WHERE amc_id = ? ORDER BY period_no').all(amcId);
    const nm = names();
    return { instalments: rows.map((p) => view(p, nm)), past_due: rows.filter((p) => p.status !== 'received' && p.due_date <= t).length, received: rows.filter((p) => p.status === 'received').length, total: rows.length };
  } catch (_) { return null; }
}

module.exports = { ensure, sync, list, decide, sweep, visitHold, summaryFor, row, referenceUsed, PERIODS, STATUS, istDay };
