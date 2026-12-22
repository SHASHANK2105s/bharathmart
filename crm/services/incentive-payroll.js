'use strict';
/**
 * Incentives -> payroll (5 Dec 2026, owner decision 3: "the incentive system should calculate and record approved
 * incentives, but must not automatically pay them").
 *
 *   1. Calculated   - after the month ends, from the incentive scheme the State Head / Branch Head / Super Admin set for
 *                     that person and month (team_incentives, services/team-admin.js) and the person's CONFIRMED orders
 *                     of that month (orders.confirmation_status = 'confirmed', counted on the enquiry owner).
 *   2. Reviewed     - the manager (right incentive_review A, own state / branch for the State Head / Branch Head) checks
 *                     performance and eligibility: eligible (may reduce the amount, with a note) or not eligible (closed).
 *   3. Approved     - an authorised person (right incentive_approval A) approves. Never the person's own incentive and
 *                     never the same person who reviewed it (four eyes). Approval passes it to the payroll calculation of
 *                     the month (payroll_ref PAYROLL-YYYY-MM): HR / Payroll is told.
 *   4. Verified     - HR / Payroll (right payroll_verification A) verifies it before salary processing; only verified
 *                     lines go into the payroll file (payroll_verification X). HR may send a line back with a reason.
 *   Nothing here pays anyone: there is no "paid" status, no bank file and no payment record.
 *
 * Duplicate payments are prevented by: one line per person per month (UNIQUE), an order counted in one line only,
 * status changes that only move from the expected status (UPDATE ... WHERE status = ?), and database triggers that refuse
 * any change to the amount once approved and any change at all once verified. Every step is in the line's history and
 * in the audit log.
 */
const db = require('../db');

const fail = (status, message, code) => { const e = new Error(message); e.status = status; if (code) e.code = code; throw e; };
const isSA = (u) => !!u && (u.tier === 'super_admin' || u.role === 'admin');
const can = (u, mod, act) => { if (isSA(u)) return true; try { return require('./rbac-discount-engine').checkModulePermission(u, mod, act); } catch (_) { return false; } };
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const IST = 5.5 * 3600000;
const thisMonth = () => new Date(Date.now() + IST).toISOString().slice(0, 7);
const prevMonth = (m = thisMonth()) => { const [y, mo] = m.split('-').map(Number); const d = new Date(Date.UTC(y, mo - 2, 1)); return d.toISOString().slice(0, 7); };
const validMonth = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m || ''));
function bounds(month) { const [y, m] = month.split('-').map(Number); return { start: Date.UTC(y, m - 1, 1) - IST, end: Date.UTC(y, m, 1) - IST }; }
const money = (n) => Math.round(Number(n || 0) * 100) / 100;
const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

const STATUS = {
  calculated: 'Calculated - waiting for the manager\'s review',
  reviewed: 'Reviewed - waiting for approval',
  not_eligible: 'Not eligible - closed by the manager',
  approved: 'Approved - in the payroll calculation, waiting for HR / Payroll',
  payroll_verified: 'Verified by HR / Payroll - goes into salary processing',
  returned: 'Sent back - recalculate and review again',
};
const BASIS = { per_order: 'Per order won', fixed_on_target: 'Fixed amount when the target is met', percent_of_sales: '% of the month\'s sales' };

let ready = false;
function ensure() {
  if (ready) return;
  db.exec(`CREATE TABLE IF NOT EXISTS team_incentives (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, month TEXT NOT NULL, basis TEXT NOT NULL, amount REAL NOT NULL,
    target_inr REAL, note TEXT, set_by INTEGER NOT NULL, set_by_tier TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
    UNIQUE(user_id, month));
  CREATE TABLE IF NOT EXISTS incentive_payouts (
    id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, month TEXT NOT NULL, scheme_id INTEGER, basis TEXT NOT NULL, rate REAL NOT NULL, target_inr REAL,
    orders_won INTEGER NOT NULL DEFAULT 0, sales_inr REAL NOT NULL DEFAULT 0, order_ids TEXT NOT NULL DEFAULT '[]',
    calculated_inr REAL NOT NULL DEFAULT 0, final_inr REAL, status TEXT NOT NULL DEFAULT 'calculated', eligible INTEGER,
    review_note TEXT, reviewed_by INTEGER, reviewed_at INTEGER, approved_by INTEGER, approved_at INTEGER, approval_note TEXT,
    payroll_ref TEXT, verified_by INTEGER, verified_at INTEGER, payroll_note TEXT, returned_by INTEGER, returned_at INTEGER, return_reason TEXT,
    calculated_by INTEGER, calculated_at INTEGER NOT NULL, history TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
    UNIQUE(user_id, month));
  CREATE INDEX IF NOT EXISTS idx_incentive_payouts_month ON incentive_payouts(month, status);
  CREATE TRIGGER IF NOT EXISTS trg_incentive_amount_locked BEFORE UPDATE OF final_inr, calculated_inr, user_id, month, order_ids ON incentive_payouts
    WHEN OLD.status IN ('approved', 'payroll_verified') BEGIN SELECT RAISE(ABORT, 'INCENTIVE_LOCKED'); END;
  CREATE TRIGGER IF NOT EXISTS trg_incentive_verified_final BEFORE UPDATE ON incentive_payouts
    WHEN OLD.status = 'payroll_verified' BEGIN SELECT RAISE(ABORT, 'INCENTIVE_LOCKED'); END;
  CREATE TRIGGER IF NOT EXISTS trg_incentive_no_delete BEFORE DELETE ON incentive_payouts
    WHEN OLD.status IN ('approved', 'payroll_verified') BEGIN SELECT RAISE(ABORT, 'INCENTIVE_LOCKED'); END;`);
  ready = true;
}

function userRow(id) { return db.prepare('SELECT id, name, email, tier, role, state, branch, branch_id, employee_code, is_active FROM users WHERE id = ?').get(Number(id)); }
function audit(actorId, action, entityId, details) {
  try { db.prepare('INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(actorId || 0, action, 'incentive_payout', String(entityId), JSON.stringify(details || {}), Date.now()); } catch (_) { /* audit optional */ }
}
function ring(userIds, title, message, key) {
  try {
    const { insertNotification } = require('../routes/notifications');
    [...new Set(userIds.map(Number).filter(Boolean))].forEach((uid) => insertNotification('supervision_request', 0, { entity_id: `${key}:${uid}`, user_id: uid, title, message }));
  } catch (_) { /* bell optional */ }
}
/** Active users holding a right (approvers, HR / Payroll) - for the bell. */
function holders(mod, act, exceptIds = []) {
  return db.prepare('SELECT id, tier, role, action_permissions FROM users WHERE is_active = 1').all()
    .filter((u) => !exceptIds.map(Number).includes(Number(u.id)) && can(u, mod, act)).map((u) => u.id);
}
function nextId() {
  const r = db.prepare("SELECT id FROM incentive_payouts WHERE id LIKE 'INC-%' ORDER BY CAST(SUBSTR(id, 5) AS INTEGER) DESC LIMIT 1").get();
  const n = r ? (parseInt(r.id.slice(4), 10) || 0) + 1 : 1;
  return `INC-${String(n).padStart(4, '0')}`;
}
function addHistory(row, entry) { let h = []; try { h = JSON.parse(row.history || '[]'); } catch (_) { h = []; } h.push({ at: Date.now(), ...entry }); return JSON.stringify(h.slice(-50)); }

// ---------------------------------------------------------------- scope: whose incentives a reviewer sees
/** The manager's view of a person: the State Head sees the own state, the Branch Head the own branch; Sales Head /
 *  Director, approvers, HR / Payroll and the Super Admin see everyone. */
function inReviewScope(viewer, person) {
  if (!viewer || !person) return false;
  if (isSA(viewer) || ['sales_head', 'sales_director'].includes(viewer.tier)) return true;
  const v = userRow(viewer.id) || viewer;
  if (v.tier === 'state_head') return same(person.state, v.state);
  if (v.tier === 'branch_head') return same(person.state, v.state) && ((v.branch_id != null && Number(person.branch_id) === Number(v.branch_id)) || (!!v.branch && same(person.branch, v.branch)));
  return can(viewer, 'incentive_review', 'A') && !['state_head', 'branch_head'].includes(v.tier);
}
function seesAll(u) { return isSA(u) || can(u, 'incentive_approval', 'V') || can(u, 'incentive_approval', 'A') || can(u, 'payroll_verification', 'V') || ['sales_head', 'sales_director'].includes(u.tier); }

// ---------------------------------------------------------------- 1. calculate
function confirmedOrders(userId, month) {
  const { start, end } = bounds(month);
  return db.prepare(`SELECT o.id, COALESCE(NULLIF(o.net_amount, 0), o.amount, 0) AS value FROM orders o JOIN leads l ON l.id = o.lead_id
    WHERE l.owner_id = ? AND o.confirmation_status = 'confirmed' AND COALESCE(o.confirmed_at, o.order_date) >= ? AND COALESCE(o.confirmed_at, o.order_date) < ?
    ORDER BY o.id`).all(Number(userId), start, end);
}
/** Orders already counted in another month's line for this person (never counted twice). */
function ordersCountedElsewhere(userId, month) {
  const set = new Set();
  db.prepare("SELECT order_ids FROM incentive_payouts WHERE user_id = ? AND month <> ? AND status <> 'not_eligible'").all(Number(userId), month)
    .forEach((r) => { try { JSON.parse(r.order_ids || '[]').forEach((id) => set.add(String(id))); } catch (_) { /* ignore */ } });
  return set;
}
/** The amount for one scheme: the target (when set) must be met for any basis; % of sales is capped by the scheme rules. */
function amountFor(scheme, orders) {
  const sales = money(orders.reduce((s, o) => s + Number(o.value || 0), 0));
  const target = scheme.target_inr != null ? Number(scheme.target_inr) : null;
  const met = target == null || sales >= target;
  let amount = 0;
  if (met) {
    if (scheme.basis === 'per_order') amount = orders.length * Number(scheme.amount);
    else if (scheme.basis === 'fixed_on_target') amount = Number(scheme.amount);
    else if (scheme.basis === 'percent_of_sales') amount = sales * Number(scheme.amount) / 100;
  }
  return { sales, target_met: met, amount: money(amount) };
}
function calculateOne(scheme, actorId) {
  const month = scheme.month;
  const counted = ordersCountedElsewhere(scheme.user_id, month);
  const orders = confirmedOrders(scheme.user_id, month).filter((o) => !counted.has(String(o.id)));
  const r = amountFor(scheme, orders);
  const now = Date.now();
  const existing = db.prepare('SELECT * FROM incentive_payouts WHERE user_id = ? AND month = ?').get(scheme.user_id, month);
  const fields = { scheme_id: scheme.id, basis: scheme.basis, rate: Number(scheme.amount), target_inr: scheme.target_inr, orders_won: orders.length, sales_inr: r.sales, order_ids: JSON.stringify(orders.map((o) => o.id)), calculated_inr: r.amount };
  if (!existing) {
    const id = nextId();
    db.prepare(`INSERT INTO incentive_payouts (id, user_id, month, scheme_id, basis, rate, target_inr, orders_won, sales_inr, order_ids, calculated_inr, status, calculated_by, calculated_at, history, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,'calculated',?,?,?,?,?)`).run(id, scheme.user_id, month, fields.scheme_id, fields.basis, fields.rate, fields.target_inr, fields.orders_won, fields.sales_inr, fields.order_ids, fields.calculated_inr, actorId || null, now,
      JSON.stringify([{ at: now, by: actorId || null, step: 'calculated', amount: r.amount, orders: orders.length, sales: r.sales }]), now, now);
    audit(actorId, 'incentive_calculated', id, { user_id: scheme.user_id, month, ...fields, order_ids: undefined });
    return { id, created: true, amount: r.amount };
  }
  if (!['calculated', 'returned'].includes(existing.status)) return { id: existing.id, locked: true, status: existing.status };
  // Nothing changed and nothing to reopen: leave the line (and its history) as it is.
  if (existing.status === 'calculated' && existing.calculated_inr === fields.calculated_inr && existing.orders_won === fields.orders_won && existing.sales_inr === fields.sales_inr
    && existing.order_ids === fields.order_ids && existing.rate === fields.rate && existing.basis === fields.basis && (existing.target_inr ?? null) === (fields.target_inr ?? null)) return { id: existing.id, unchanged: true, amount: existing.calculated_inr };
  db.prepare(`UPDATE incentive_payouts SET scheme_id = ?, basis = ?, rate = ?, target_inr = ?, orders_won = ?, sales_inr = ?, order_ids = ?, calculated_inr = ?, final_inr = NULL, status = 'calculated',
      calculated_by = ?, calculated_at = ?, history = ?, updated_at = ? WHERE id = ? AND status IN ('calculated', 'returned')`)
    .run(fields.scheme_id, fields.basis, fields.rate, fields.target_inr, fields.orders_won, fields.sales_inr, fields.order_ids, fields.calculated_inr, actorId || null, now,
      addHistory(existing, { by: actorId || null, step: 'recalculated', amount: r.amount, orders: orders.length, sales: r.sales }), now, existing.id);
  audit(actorId, 'incentive_recalculated', existing.id, { user_id: scheme.user_id, month, before: existing.calculated_inr, after: r.amount });
  return { id: existing.id, recalculated: true, amount: r.amount };
}
/** Calculate (or recalculate open lines) for a finished month - the people in the caller's scope. */
function calculate(user, body = {}) {
  ensure();
  if (!can(user, 'incentive_review', 'A')) fail(403, 'Calculating incentives needs the Incentive Review right', 'NO_RIGHT');
  const month = validMonth(body.month) ? body.month : prevMonth();
  if (month >= thisMonth()) fail(400, 'Incentives are calculated after the month has ended', 'MONTH_NOT_ENDED');
  const schemes = db.prepare('SELECT * FROM team_incentives WHERE month = ?').all(month)
    .filter((s) => { const p = userRow(s.user_id); return p && inReviewScope(user, p) && (body.user_id == null || Number(body.user_id) === Number(s.user_id)); });
  const results = schemes.map((s) => ({ user_id: s.user_id, ...calculateOne(s, user.id) }));
  return { month, schemes: schemes.length, created: results.filter((r) => r.created).length, recalculated: results.filter((r) => r.recalculated).length, unchanged: results.filter((r) => r.unchanged).length, locked: results.filter((r) => r.locked).length, results };
}
/** Daily: last month's schemes get a calculated line automatically (lines already reviewed or later are left alone). */
function autoCalculate(now = Date.now()) {
  ensure();
  const month = prevMonth(new Date(now + IST).toISOString().slice(0, 7));
  let created = 0;
  for (const s of db.prepare('SELECT * FROM team_incentives WHERE month = ?').all(month)) {
    if (db.prepare('SELECT 1 FROM incentive_payouts WHERE user_id = ? AND month = ?').get(s.user_id, month)) continue;
    const r = calculateOne(s, null); if (r.created) created += 1;
  }
  return { month, created };
}

// ---------------------------------------------------------------- 2-4. review, approve, verify, send back
function load(id) { ensure(); const r = db.prepare('SELECT * FROM incentive_payouts WHERE id = ?').get(String(id || '')); if (!r) fail(404, 'Incentive line not found'); return r; }
function notOwn(user, row, what) { if (Number(row.user_id) === Number(user.id)) fail(403, `You cannot ${what} your own incentive`, 'OWN_INCENTIVE'); }
function move(row, from, set, histEntry) {
  const cols = Object.keys(set);
  const info = db.prepare(`UPDATE incentive_payouts SET ${cols.map((c) => `${c} = ?`).join(', ')}, history = ?, updated_at = ? WHERE id = ? AND status = ?`)
    .run(...cols.map((c) => set[c]), addHistory(row, histEntry), Date.now(), row.id, from);
  if (!info.changes) fail(409, 'This incentive line was changed by someone else - reload and try again', 'STALE');
}

function review(user, id, b = {}) {
  const row = load(id);
  if (!can(user, 'incentive_review', 'A')) fail(403, 'Reviewing incentives needs the Incentive Review right', 'NO_RIGHT');
  const person = userRow(row.user_id);
  if (!inReviewScope(user, person)) fail(403, 'That person is not in your team', 'OUT_OF_SCOPE');
  notOwn(user, row, 'review');
  if (row.status !== 'calculated') fail(409, `Only a calculated line can be reviewed (this one is: ${STATUS[row.status] || row.status})`, 'WRONG_STATUS');
  if (row.month >= thisMonth()) fail(400, 'The month has not ended yet', 'MONTH_NOT_ENDED');
  const note = String(b.note || '').trim().slice(0, 500);
  if (b.eligible === false || b.eligible === 'false' || b.eligible === 0) {
    if (note.length < 5) fail(400, 'Say why the person is not eligible', 'REASON_REQUIRED');
    move(row, 'calculated', { status: 'not_eligible', eligible: 0, final_inr: 0, review_note: note, reviewed_by: user.id, reviewed_at: Date.now() }, { by: user.id, step: 'not_eligible', note });
    audit(user.id, 'incentive_not_eligible', row.id, { user_id: row.user_id, month: row.month, note });
    ring([row.user_id], `Incentive for ${row.month}`, `Your incentive for ${row.month} was reviewed: not eligible. ${note}`, `incpay-${row.id}-ne`);
    return { ok: true, id: row.id, status: 'not_eligible' };
  }
  let final = row.calculated_inr;
  if (b.final_inr !== undefined && b.final_inr !== null && b.final_inr !== '') {
    final = money(b.final_inr);
    if (!Number.isFinite(final) || final < 0) fail(400, 'Enter a valid amount', 'BAD_AMOUNT');
    if (final > row.calculated_inr) fail(400, `The reviewed amount cannot be more than the calculated ${inr(row.calculated_inr)}`, 'ABOVE_CALCULATED');
    if (final < row.calculated_inr && note.length < 5) fail(400, 'Say why the amount is reduced', 'REASON_REQUIRED');
  }
  move(row, 'calculated', { status: 'reviewed', eligible: 1, final_inr: final, review_note: note || null, reviewed_by: user.id, reviewed_at: Date.now() }, { by: user.id, step: 'reviewed', amount: final, note: note || undefined });
  audit(user.id, 'incentive_reviewed', row.id, { user_id: row.user_id, month: row.month, calculated_inr: row.calculated_inr, final_inr: final, note: note || null });
  ring(holders('incentive_approval', 'A', [row.user_id, user.id]), 'Incentive to approve', `${(person || {}).name || 'An employee'}: ${inr(final)} for ${row.month}, reviewed by ${user.name || 'the manager'}.`, `incpay-${row.id}-rev-${Date.now()}`);
  return { ok: true, id: row.id, status: 'reviewed', final_inr: final };
}

function approve(user, id, b = {}) {
  const row = load(id);
  if (!can(user, 'incentive_approval', 'A')) fail(403, 'Approving incentives needs the Incentive Approval right', 'NO_RIGHT');
  notOwn(user, row, 'approve');
  if (row.status !== 'reviewed') fail(409, `Only a reviewed line can be approved (this one is: ${STATUS[row.status] || row.status})`, 'WRONG_STATUS');
  if (Number(row.reviewed_by) === Number(user.id)) fail(403, 'The person who reviewed an incentive cannot also approve it - another authorised person approves', 'SAME_REVIEWER');
  const note = String(b.note || '').trim().slice(0, 500) || null;
  const ref = `PAYROLL-${row.month}`;
  move(row, 'reviewed', { status: 'approved', approved_by: user.id, approved_at: Date.now(), approval_note: note, payroll_ref: ref }, { by: user.id, step: 'approved', amount: row.final_inr, note: note || undefined, payroll_ref: ref });
  audit(user.id, 'incentive_approved', row.id, { user_id: row.user_id, month: row.month, final_inr: row.final_inr, payroll_ref: ref });
  const person = userRow(row.user_id) || {};
  ring(holders('payroll_verification', 'A', [row.user_id]), 'Incentive to verify for payroll', `${person.name || 'An employee'}: ${inr(row.final_inr)} for ${row.month} (${ref}). Verify it before salary processing.`, `incpay-${row.id}-appr`);
  ring([row.user_id], `Incentive for ${row.month} approved`, `${inr(row.final_inr)} was approved and passed to payroll. HR / Payroll verifies it before salary processing; it is not paid until then.`, `incpay-${row.id}-appr-emp`);
  return { ok: true, id: row.id, status: 'approved', payroll_ref: ref };
}

function verify(user, id, b = {}) {
  const row = load(id);
  if (!can(user, 'payroll_verification', 'A')) fail(403, 'Verifying incentives for payroll needs the Payroll Verification right', 'NO_RIGHT');
  notOwn(user, row, 'verify');
  if (row.status !== 'approved') fail(409, `Only an approved line can be verified (this one is: ${STATUS[row.status] || row.status})`, 'WRONG_STATUS');
  const note = String(b.note || '').trim().slice(0, 500) || null;
  move(row, 'approved', { status: 'payroll_verified', verified_by: user.id, verified_at: Date.now(), payroll_note: note }, { by: user.id, step: 'payroll_verified', note: note || undefined });
  audit(user.id, 'incentive_payroll_verified', row.id, { user_id: row.user_id, month: row.month, final_inr: row.final_inr, payroll_ref: row.payroll_ref });
  ring([row.user_id], `Incentive for ${row.month} verified`, `HR / Payroll verified ${inr(row.final_inr)}; it goes into salary processing (${row.payroll_ref}).`, `incpay-${row.id}-ver`);
  return { ok: true, id: row.id, status: 'payroll_verified' };
}

/** Send back with a reason: the approver (a reviewed line) or HR / Payroll (an approved line, before verification). */
function sendBack(user, id, b = {}) {
  const row = load(id);
  const reason = String(b.reason || '').trim().slice(0, 500);
  if (reason.length < 5) fail(400, 'Give the reason for sending it back', 'REASON_REQUIRED');
  notOwn(user, row, 'send back');
  if (row.status === 'reviewed') { if (!can(user, 'incentive_approval', 'A')) fail(403, 'Sending back a reviewed incentive needs the Incentive Approval right', 'NO_RIGHT'); }
  else if (row.status === 'approved') { if (!can(user, 'payroll_verification', 'A')) fail(403, 'Sending back an approved incentive needs the Payroll Verification right', 'NO_RIGHT'); }
  else fail(409, `This line cannot be sent back (it is: ${STATUS[row.status] || row.status})`, 'WRONG_STATUS');
  const from = row.status;
  // Leaving "approved": the amount stays as recorded until it is recalculated (the trigger allows only the status move).
  move(row, from, { status: 'returned', returned_by: user.id, returned_at: Date.now(), return_reason: reason }, { by: user.id, step: 'returned', from, reason });
  audit(user.id, 'incentive_sent_back', row.id, { user_id: row.user_id, month: row.month, from, reason });
  ring([row.reviewed_by, row.approved_by].filter((x) => x && Number(x) !== Number(user.id)), `Incentive sent back (${row.month})`, `${(userRow(row.user_id) || {}).name || 'An employee'}: ${reason}`, `incpay-${row.id}-back-${Date.now()}`);
  return { ok: true, id: row.id, status: 'returned' };
}

// ---------------------------------------------------------------- lists, payroll file, own history
const nameOf = (id) => (id ? ((userRow(id) || {}).name || '') : '');
function shape(r, user) {
  const p = userRow(r.user_id) || {};
  const own = Number(r.user_id) === Number(user.id);
  return {
    id: r.id, user_id: r.user_id, name: p.name || '', employee_code: p.employee_code || '', tier: p.tier || '', state: p.state || '', branch: p.branch || '',
    month: r.month, basis: r.basis, basis_label: BASIS[r.basis] || r.basis, rate: r.rate, target_inr: r.target_inr, orders_won: r.orders_won, sales_inr: r.sales_inr,
    calculated_inr: r.calculated_inr, final_inr: r.final_inr, status: r.status, status_label: STATUS[r.status] || r.status, payroll_ref: r.payroll_ref,
    review_note: r.review_note, reviewed_by: nameOf(r.reviewed_by), reviewed_at: r.reviewed_at, approved_by: nameOf(r.approved_by), approved_at: r.approved_at,
    verified_by: nameOf(r.verified_by), verified_at: r.verified_at, return_reason: r.return_reason, returned_by: nameOf(r.returned_by), calculated_at: r.calculated_at,
    history: (() => { try { return JSON.parse(r.history || '[]').map((h) => ({ ...h, by_name: nameOf(h.by) })); } catch (_) { return []; } })(),
    can: {
      review: !own && r.status === 'calculated' && r.month < thisMonth() && can(user, 'incentive_review', 'A') && inReviewScope(user, p),
      approve: !own && r.status === 'reviewed' && can(user, 'incentive_approval', 'A') && Number(r.reviewed_by) !== Number(user.id),
      verify: !own && r.status === 'approved' && can(user, 'payroll_verification', 'A'),
      send_back: !own && ((r.status === 'reviewed' && can(user, 'incentive_approval', 'A')) || (r.status === 'approved' && can(user, 'payroll_verification', 'A'))),
      recalculate: r.status === 'calculated' || r.status === 'returned' ? (can(user, 'incentive_review', 'A') && inReviewScope(user, p)) : false,
    },
  };
}
function list(user, q = {}) {
  ensure();
  const any = can(user, 'incentive_review', 'A') || can(user, 'incentive_approval', 'V') || can(user, 'incentive_approval', 'A') || can(user, 'payroll_verification', 'V') || can(user, 'payroll_verification', 'A');
  if (!any) fail(403, 'Incentive payouts need the Incentive Review, Approval or Payroll Verification right', 'NO_RIGHT');
  const month = validMonth(q.month) ? q.month : null;
  const rows = db.prepare(`SELECT * FROM incentive_payouts ${month ? 'WHERE month = ?' : ''} ORDER BY month DESC, id DESC LIMIT 1000`).all(...(month ? [month] : []))
    .filter((r) => seesAll(user) || inReviewScope(user, userRow(r.user_id)));
  const items = rows.filter((r) => !q.status || r.status === q.status).map((r) => shape(r, user));
  const totals = {};
  for (const k of Object.keys(STATUS)) { const g = rows.filter((r) => r.status === k); totals[k] = { count: g.length, amount: money(g.reduce((s, r) => s + Number(r.final_inr != null ? r.final_inr : r.calculated_inr), 0)) }; }
  // Schemes of the month with no line yet (so the manager sees who still needs a calculation).
  const schemeMonth = month || prevMonth();
  const withLine = new Set(db.prepare('SELECT user_id FROM incentive_payouts WHERE month = ?').all(schemeMonth).map((r) => r.user_id));
  const pending_schemes = db.prepare('SELECT * FROM team_incentives WHERE month = ?').all(schemeMonth)
    .filter((s) => !withLine.has(s.user_id)).map((s) => ({ ...s, person: userRow(s.user_id) })).filter((s) => s.person && (seesAll(user) || inReviewScope(user, s.person)))
    .map((s) => ({ user_id: s.user_id, name: s.person.name, month: s.month, basis_label: BASIS[s.basis], rate: s.amount, target_inr: s.target_inr }));
  return {
    month, default_month: prevMonth(), this_month: thisMonth(), statuses: STATUS, totals, items, pending_schemes,
    can: { calculate: can(user, 'incentive_review', 'A'), approve: can(user, 'incentive_approval', 'A'), verify: can(user, 'payroll_verification', 'A'),
      export: can(user, 'payroll_verification', 'X') && require('../middleware/auth').canExport(user, 'payroll_verification') },
  };
}
function payrollCsv(user, q = {}) {
  ensure();
  if (!(can(user, 'payroll_verification', 'X') && require('../middleware/auth').canExport(user, 'payroll_verification'))) fail(403, 'The payroll file needs the Export right on Payroll Verification', 'EXPORT_NOT_ALLOWED');
  const month = validMonth(q.month) ? q.month : prevMonth();
  const rows = db.prepare("SELECT * FROM incentive_payouts WHERE month = ? AND status = 'payroll_verified' ORDER BY id").all(month);
  const { csvEscape } = require('../routes/export');
  const head = ['Payroll ref', 'Line', 'Employee code', 'Employee', 'Month', 'Basis', 'Orders', 'Sales (₹)', 'Calculated (₹)', 'Incentive to pay in salary (₹)', 'Reviewed by', 'Approved by', 'Verified by', 'Verified on'];
  const lines = rows.map((r) => { const p = userRow(r.user_id) || {}; return [r.payroll_ref, r.id, p.employee_code || '', p.name || '', r.month, BASIS[r.basis] || r.basis, r.orders_won, r.sales_inr, r.calculated_inr, r.final_inr, nameOf(r.reviewed_by), nameOf(r.approved_by), nameOf(r.verified_by), r.verified_at ? new Date(r.verified_at + IST).toISOString().slice(0, 10) : '']; });
  audit(user.id, 'incentive_payroll_file_exported', `PAYROLL-${month}`, { month, lines: rows.length, total: money(rows.reduce((s, r) => s + Number(r.final_inr || 0), 0)) });
  return { filename: `incentives-payroll-${month}.csv`, csv: `﻿${[head, ...lines].map((row) => row.map((v) => csvEscape(v)).join(',')).join('\r\n')}` };
}
/** The signed-in person's own incentive lines (any role, read-only). */
function mine(user) {
  ensure();
  return db.prepare('SELECT * FROM incentive_payouts WHERE user_id = ? ORDER BY month DESC LIMIT 24').all(user.id)
    .map((r) => ({ id: r.id, month: r.month, basis_label: BASIS[r.basis] || r.basis, orders_won: r.orders_won, sales_inr: r.sales_inr, calculated_inr: r.calculated_inr, final_inr: r.final_inr, status: r.status, status_label: STATUS[r.status] || r.status, payroll_ref: r.payroll_ref, review_note: r.review_note }));
}

module.exports = { ensure, calculate, autoCalculate, review, approve, verify, sendBack, list, payrollCsv, mine, amountFor, STATUS, BASIS, thisMonth, prevMonth };
