/**
 * Collections: instalment payment plans, payments reported by the Sales Engineer and checked by
 * Accounts, and automatic payment follow-ups (17 Oct 2026, decided with the user):
 *
 *  - Payment plan per order: instalments that add up to the GST-inclusive payable
 *    (services/order-balance.js orderPayable). Each is due on a DATE or on a MILESTONE
 *    (order confirmed / dispatched / installed - the date fills in when the milestone happens).
 *  - Maker-checker: a payment the engineer records goes to payment_reports as "awaiting check".
 *    Only when Accounts (or management) verifies it is it written to order_payments, which stays
 *    the ledger of verified money - so every existing balance, report and incentive total keeps
 *    counting verified money only, unchanged. Nobody verifies their own report.
 *  - Verified money is applied to the oldest unpaid instalment first.
 *  - Follow-ups (settings, defaults chosen by the user): a reminder N days before the due date
 *    (default 3), a "collect today" on the due date, then escalation to the Branch Head and State
 *    Head after 7 and 15 days overdue. A customer's promise-to-pay date moves only the engineer's own
 *    follow-up; escalation still counts from the original due date.
 */

const db = require('../db');
const { audit } = require('../routes/audit-log');
const { orderPayable } = require('./order-balance');

const MILESTONES = {
  order_confirmed: { label: 'Order confirmed', column: 'confirmed_at' },
  dispatch: { label: 'Dispatch', column: 'dispatch_date' },
  installation: { label: 'Installation complete', column: 'installation_completed_at' },
};
const METHODS = ['NEFT', 'RTGS', 'IMPS', 'UPI', 'Cheque', 'Cash', 'Demand Draft', 'Other'];
const DAY = 86400000;
const TOLERANCE = 1; // rupees, same as the paid-status tolerance in order-balance.js
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

let ready = false;
function ensureSchema() {
  if (ready) return;
  db.exec(`CREATE TABLE IF NOT EXISTS order_payment_plan (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    label TEXT NOT NULL,
    amount REAL NOT NULL,
    pct REAL,
    due_type TEXT NOT NULL,
    due_date INTEGER,
    milestone TEXT,
    promise_date INTEGER,
    promise_note TEXT,
    dispute_note TEXT,
    disputed_at INTEGER,
    created_by INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_payment_plan_order ON order_payment_plan(order_id)');
  db.exec(`CREATE TABLE IF NOT EXISTS payment_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id TEXT NOT NULL,
    amount REAL NOT NULL,
    payment_date INTEGER NOT NULL,
    payment_method TEXT NOT NULL,
    reference_number TEXT,
    notes TEXT,
    proof_path TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    reported_by INTEGER NOT NULL,
    reported_at INTEGER NOT NULL,
    reviewed_by INTEGER,
    reviewed_at INTEGER,
    review_note TEXT,
    payment_id INTEGER
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_payment_reports_status ON payment_reports(status)');
  // Which instalment the engineer recorded the payment against (display only; money is still
  // applied oldest instalment first). Nullable: older reports have no link.
  const reportCols = db.prepare('PRAGMA table_info(payment_reports)').all().map((c) => c.name);
  if (!reportCols.includes('instalment_id')) db.exec('ALTER TABLE payment_reports ADD COLUMN instalment_id INTEGER');
  if (!reportCols.includes('instalment_label')) db.exec('ALTER TABLE payment_reports ADD COLUMN instalment_label TEXT');
  // D-A: payments entered on the Accounts screen by someone who is not Accounts wait here too.
  // payment_type keeps the advance/balance/full they chose; source marks where it came from.
  if (!reportCols.includes('payment_type')) db.exec('ALTER TABLE payment_reports ADD COLUMN payment_type TEXT');
  if (!reportCols.includes('source')) db.exec('ALTER TABLE payment_reports ADD COLUMN source TEXT');
  if (!reportCols.includes('idempotency_key')) db.exec('ALTER TABLE payment_reports ADD COLUMN idempotency_key TEXT');
  db.exec(`CREATE TABLE IF NOT EXISTS collection_followups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    instalment_id INTEGER NOT NULL,
    kind TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE(instalment_id, kind)
  )`);
  ready = true;
}

function readSetting(key) {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key);
  if (!row) return undefined;
  try { return JSON.parse(row.value); } catch (_) { return undefined; }
}
/** Defaults chosen by the user on 17 Oct 2026; editable as settings. */
function getConfig() {
  const before = Number(readSetting('collections_reminder_days_before'));
  const esc = readSetting('collections_escalation_days');
  return {
    reminder_days_before: Number.isFinite(before) && before >= 0 ? before : 3,
    escalation_days: Array.isArray(esc) && esc.length === 2 && esc.every((n) => Number.isFinite(Number(n)) && Number(n) > 0) ? esc.map(Number) : [7, 15],
  };
}

const istDay = (ts) => new Date(ts + 5.5 * 3600000).toISOString().slice(0, 10);
function istStartOfDay(ts) {
  const d = istDay(ts);
  return Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))) - 5.5 * 3600000;
}

function verifiedPaid(orderId) {
  return round2(db.prepare('SELECT amount FROM order_payments WHERE order_id = ?').all(orderId)
    .reduce((s, p) => s + (parseFloat(String(p.amount).replace(/[^0-9.]/g, '')) || 0), 0));
}
function pendingReported(orderId) {
  ensureSchema();
  return round2(db.prepare("SELECT COALESCE(SUM(amount), 0) s FROM payment_reports WHERE order_id = ? AND status = 'pending'").get(orderId).s);
}

/** Effective due timestamp: the fixed date, or when the milestone happened (null while waiting). */
function effectiveDue(inst, order) {
  if (inst.due_type === 'date') return inst.due_date || null;
  const m = MILESTONES[inst.milestone];
  return m && order ? (order[m.column] || null) : null;
}

/** The plan with verified money applied oldest instalment first, and each instalment's status. */
function getPlan(order, now = Date.now()) {
  ensureSchema();
  const rows = db.prepare('SELECT * FROM order_payment_plan WHERE order_id = ? ORDER BY seq').all(order.id);
  let pool = verifiedPaid(order.id);
  const todayStart = istStartOfDay(now);
  const cfg = getConfig();
  return rows.map((r) => {
    const applied = Math.min(pool, r.amount);
    pool = round2(pool - applied);
    const remaining = round2(r.amount - applied);
    const due = effectiveDue(r, order);
    let status;
    if (remaining <= TOLERANCE) status = 'paid';
    else if (!due) status = 'waiting_milestone';
    else if (due < todayStart) status = 'overdue';
    else if (due < todayStart + DAY) status = 'due_today';
    else if (due < todayStart + (cfg.reminder_days_before + 1) * DAY) status = 'due_soon';
    else status = 'upcoming';
    return {
      id: r.id, seq: r.seq, label: r.label, amount: r.amount, pct: r.pct,
      due_type: r.due_type, due_date: r.due_date, milestone: r.milestone,
      milestone_label: r.milestone ? (MILESTONES[r.milestone] || {}).label : null,
      effective_due: due, paid: round2(applied), remaining: remaining <= TOLERANCE ? 0 : remaining,
      status, partially_paid: applied > 0 && remaining > TOLERANCE,
      days_overdue: status === 'overdue' ? Math.floor((todayStart - istStartOfDay(due)) / DAY) : 0,
      promise_date: r.promise_date, promise_note: r.promise_note, dispute_note: r.dispute_note, disputed_at: r.disputed_at,
    };
  });
}

function summary(order) {
  ensureSchema();
  const payable = orderPayable(order);
  const received = verifiedPaid(order.id);
  const awaiting = pendingReported(order.id);
  const plan = getPlan(order);
  const next = plan.find((i) => i.status !== 'paid') || null;
  const reports = db.prepare(`SELECT r.*, u.name AS reported_by_name, v.name AS reviewed_by_name FROM payment_reports r
    LEFT JOIN users u ON u.id = r.reported_by LEFT JOIN users v ON v.id = r.reviewed_by
    WHERE r.order_id = ? ORDER BY r.reported_at DESC`).all(order.id)
    .map((r) => ({ ...r, proof_path: undefined, has_proof: Boolean(r.proof_path), proof_kind: r.proof_path ? (/\.pdf$/i.test(r.proof_path) ? 'pdf' : 'image') : null }));
  const ledger = db.prepare('SELECT id, amount, type, payment_method, reference_number, payment_date, created_at FROM order_payments WHERE order_id = ? ORDER BY COALESCE(payment_date, created_at)').all(order.id);
  return {
    order_id: order.id,
    payable: round2(payable),
    received,
    awaiting_check: awaiting,
    balance_due: Math.max(0, round2(payable - received)) <= TOLERANCE ? 0 : Math.max(0, round2(payable - received)),
    has_plan: plan.length > 0,
    plan,
    next_due: next,
    reports,
    ledger,
    methods: METHODS,
    milestones: Object.entries(MILESTONES).map(([key, m]) => ({ key, label: m.label })),
    config: getConfig(),
  };
}

/** Replace the plan. Returns { status, body }. */
function savePlan(order, input, user, opts = {}) {
  ensureSchema();
  const list = Array.isArray(input.instalments) ? input.instalments : null;
  if (!list || list.length === 0) return { status: 400, body: { error: 'Add at least one instalment' } };
  // 13 Dec 2026 (owner 28 Nov, SE final corrections): at most 4 instalments, the quotation rule. A plan saved before
  // this rule with more rows can still be edited up to the old 12.
  const MAX = require('./salesman-discount-rule').MAX_INSTALMENTS;
  const oldCount = db.prepare('SELECT COUNT(*) n FROM order_payment_plan WHERE order_id = ?').get(order.id).n;
  const limit = oldCount > MAX ? 12 : MAX;
  if (list.length > limit) return { status: 400, body: { error: `At most ${limit} instalments`, code: 'MAX_INSTALMENTS' } };
  const payable = round2(orderPayable(order));
  if (!(payable > 0)) return { status: 400, body: { error: 'This order has no payable amount to plan' } };
  const rows = [];
  for (const [i, raw] of list.entries()) {
    const label = String(raw.label || '').trim().slice(0, 80);
    if (!label) return { status: 400, body: { error: `Instalment ${i + 1}: enter a name (for example "Advance")` } };
    const hasPct = raw.pct !== undefined && raw.pct !== null && String(raw.pct).trim() !== '';
    const hasAmt = raw.amount !== undefined && raw.amount !== null && String(raw.amount).trim() !== '';
    if (hasPct === hasAmt) return { status: 400, body: { error: `Instalment ${i + 1}: enter either a percentage or an amount` } };
    let pct = null; let amount;
    if (hasPct) {
      pct = Number(raw.pct);
      if (!(pct > 0 && pct <= 100)) return { status: 400, body: { error: `Instalment ${i + 1}: percentage must be above 0 and at most 100` } };
      amount = round2(payable * pct / 100);
    } else {
      amount = round2(raw.amount);
      if (!(amount > 0)) return { status: 400, body: { error: `Instalment ${i + 1}: amount must be greater than zero` } };
    }
    const dueType = raw.due_type === 'milestone' ? 'milestone' : (raw.due_type === 'date' ? 'date' : null);
    if (!dueType) return { status: 400, body: { error: `Instalment ${i + 1}: choose a due date or a milestone` } };
    let dueDate = null; let milestone = null;
    if (dueType === 'date') {
      const rawDate = String(raw.due_date || '');
      // Date-only plans keep their legacy midnight IST interpretation. A datetime-local value is explicitly IST so
      // saved schedule times do not depend on the server machine's timezone.
      const parsed = typeof raw.due_date === 'number' ? raw.due_date
        : /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? new Date(`${rawDate}T00:00:00+05:30`).getTime()
          : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(rawDate) ? new Date(`${rawDate}:00+05:30`).getTime()
            : new Date(rawDate).getTime();
      dueDate = parsed;
      if (!Number.isFinite(dueDate)) return { status: 400, body: { error: `Instalment ${i + 1}: enter a valid due date` } };
    } else {
      milestone = String(raw.milestone || '');
      if (!MILESTONES[milestone]) return { status: 400, body: { error: `Instalment ${i + 1}: choose a milestone (${Object.keys(MILESTONES).join(', ')})` } };
    }
    rows.push({ seq: i + 1, label, amount, pct, due_type: dueType, due_date: dueDate, milestone });
  }
  // Rounding of percentages is absorbed by the last instalment, so the plan always adds up exactly.
  const total = round2(rows.reduce((s, r) => s + r.amount, 0));
  const diff = round2(payable - total);
  if (Math.abs(diff) > TOLERANCE) {
    return { status: 400, body: { error: `The instalments add up to ₹${total.toLocaleString('en-IN')} but the order total incl. GST is ₹${payable.toLocaleString('en-IN')} (difference ₹${diff.toLocaleString('en-IN')})`, code: 'PLAN_TOTAL_MISMATCH', payable, total } };
  }
  rows[rows.length - 1].amount = round2(rows[rows.length - 1].amount + diff);

  const before = db.prepare('SELECT label, amount, due_type, due_date, milestone FROM order_payment_plan WHERE order_id = ? ORDER BY seq').all(order.id);
  const reason = String(input.reason || '').trim();
  // 12 Dec 2026: Super Admin minimum advance (off by default). Checked on a new plan only, so existing orders keep theirs.
  if (!before.length && !opts.skipMinAdvance) { const adv = require('./sales-handover').advanceProblem(rows, payable); if (adv) return { status: 400, body: { error: adv, code: 'MIN_ADVANCE' } }; }
  if (before.length && verifiedPaid(order.id) > 0 && !reason) {
    return { status: 400, body: { error: 'Payments have already been received on this order: give a reason for changing the plan', code: 'REASON_REQUIRED' } };
  }
  const now = Date.now();
  db.transaction(() => {
    const oldSeq = new Map(db.prepare('SELECT id, seq FROM order_payment_plan WHERE order_id = ?').all(order.id).map((r) => [r.id, r.seq]));
    db.prepare('DELETE FROM order_payment_plan WHERE order_id = ?').run(order.id);
    const ins = db.prepare(`INSERT INTO order_payment_plan (order_id, seq, label, amount, pct, due_type, due_date, milestone, created_by, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`);
    const newIdBySeq = new Map(rows.map((r) => [r.seq, Number(ins.run(order.id, r.seq, r.label, r.amount, r.pct, r.due_type, r.due_date, r.milestone, user.id, now).lastInsertRowid)]));
    // Payments recorded against an instalment follow it to the new plan by position; the label
    // snapshot on the report keeps history readable if that position no longer exists.
    const relink = db.prepare('UPDATE payment_reports SET instalment_id = ? WHERE order_id = ? AND instalment_id = ?');
    for (const [oldId, seq] of oldSeq) relink.run(newIdBySeq.get(seq) || null, order.id, oldId);
  })();
  audit(user.id, before.length ? 'payment_plan_changed' : 'payment_plan_created', 'order', order.id, { before, after: rows, reason: reason || null, payable });
  // D1: a plan closes the "payment plan needed" exception; the hand-over is re-checked against the new plan.
  try { const auto = require('./payment-plan-auto'); auto.resolveException(order.id, user, before.length ? 'plan changed' : 'plan entered'); auto.evaluateHandover(order.id, user); } catch (_) { /* never blocks the plan */ }
  return { status: 200, body: summary(db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id)) };
}

/** Engineer (or manager) records a payment the customer made; it waits for an Accounts check. */
function reportPayment(order, input, proofPath, user) {
  ensureSchema();
  const amount = round2(input.amount);
  if (!(amount > 0)) return { status: 400, body: { error: 'Enter the amount received' } };
  const method = String(input.payment_method || '');
  if (!METHODS.includes(method)) return { status: 400, body: { error: `Choose how it was paid (${METHODS.join(', ')})` } };
  const ref = String(input.reference_number || '').trim().slice(0, 80);
  if (method !== 'Cash' && !ref) return { status: 400, body: { error: 'Enter the UTR / cheque / transaction number so Accounts can match it' } };
  const paidOn = new Date(String(input.payment_date || '') + (String(input.payment_date || '').length === 10 ? 'T12:00:00+05:30' : '')).getTime();
  if (!Number.isFinite(paidOn)) return { status: 400, body: { error: 'Enter the date the customer paid' } };
  if (paidOn > Date.now() + DAY) return { status: 400, body: { error: 'The payment date cannot be in the future' } };
  const payable = orderPayable(order);
  const open = round2(payable - verifiedPaid(order.id) - pendingReported(order.id));
  if (payable > 0 && amount > open + 0.01) {
    return { status: 400, body: { error: `This is more than what is still open on the order (₹${Math.max(0, open).toLocaleString('en-IN')} incl. GST, after payments awaiting check)`, code: 'EXCEEDS_OPEN_BALANCE' } };
  }
  if (ref) {
    const dup = db.prepare("SELECT id FROM payment_reports WHERE order_id = ? AND reference_number = ? AND status != 'rejected'").get(order.id, ref)
      || db.prepare('SELECT id FROM order_payments WHERE order_id = ? AND reference_number = ?').get(order.id, ref);
    if (dup) return { status: 409, body: { error: 'A payment with this reference number is already recorded on this order', code: 'DUPLICATE_REFERENCE' } };
  }
  let inst = null;
  if (input.instalment_id !== undefined && input.instalment_id !== null && String(input.instalment_id).trim() !== '') {
    inst = db.prepare('SELECT id, label FROM order_payment_plan WHERE id = ? AND order_id = ?').get(Number(input.instalment_id), order.id);
    if (!inst) return { status: 400, body: { error: 'That instalment is not part of this order\'s payment plan', code: 'UNKNOWN_INSTALMENT' } };
  }
  // Report setup problems only after validating the entered payment details, but before inserting
  // anything, so the engineer sees the actionable form error and no orphan report is created.
  if (['NEFT', 'RTGS', 'IMPS', 'UPI', 'Cheque', 'Demand Draft'].includes(method)) {
    try {
      const finance = require('./finance-panel'); finance.ensure();
      const accounts = db.prepare("SELECT id FROM fin_bank_accounts WHERE status = 'active'").all();
      if (!accounts.length) return { status: 409, body: { error: 'No active company bank account is set up, so Accounts cannot match this payment. Ask the Finance team to add it in Finance -> Bank Accounts, then try again.', code: 'BANK_ACCOUNT_NOT_CONFIGURED' } };
    } catch (_) {
      return { status: 503, body: { error: 'The Finance bank-account list is unavailable right now. Try again later or ask the Finance team for help.', code: 'BANK_ACCOUNT_LOOKUP_FAILED' } };
    }
  }
  const approvers = db.prepare("SELECT id, role, tier FROM users WHERE tier = 'accounts' AND is_active = 1").all();
  const canReview = approvers.some((u) => require('./rbac-discount-engine').checkModulePermission(u, 'payment_verification', 'A'));
  if (!canReview) return { status: 503, body: { error: 'No active Accounts reviewer is set up to verify this payment. Ask the Super Admin to activate an Accounts user with Payment Verification approval access.', code: 'ACCOUNTS_REVIEWER_UNAVAILABLE' } };
  const now = Date.now();
  const info = db.prepare(`INSERT INTO payment_reports (order_id, amount, payment_date, payment_method, reference_number, notes, proof_path, status, reported_by, reported_at, instalment_id, instalment_label)
    VALUES (?,?,?,?,?,?,?, 'pending', ?, ?, ?, ?)`).run(order.id, amount, paidOn, method, ref || null, input.notes ? String(input.notes).trim().slice(0, 500) : null, proofPath || null, user.id, now, inst ? inst.id : null, inst ? inst.label : null);
  audit(user.id, 'payment_reported', 'order', order.id, { report_id: Number(info.lastInsertRowid), amount, method, reference: ref || null, has_proof: Boolean(proofPath), instalment_id: inst ? inst.id : null });
  notifyAccounts(order, Number(info.lastInsertRowid), amount, user);
  return { status: 201, body: { report_id: Number(info.lastInsertRowid), ...summary(order) } };
}

/**
 * D-A: a payment entered through POST /api/accounts/orders/:id/payments by anyone other than the
 * Accounts role becomes a PENDING report in the same two-person check (a different person verifies
 * it; reviewReport writes the ledger). The route has already validated the amount, type and cap.
 */
function reportAccountsRoutePayment(order, input, user) {
  ensureSchema();
  const now = Date.now();
  const paidOn = Number.isFinite(input.payment_date) ? input.payment_date : now;
  const info = db.prepare(`INSERT INTO payment_reports (order_id, amount, payment_date, payment_method, reference_number, notes, proof_path, status, reported_by, reported_at, payment_type, source, idempotency_key)
    VALUES (?,?,?,?,?,?, NULL, 'pending', ?, ?, ?, 'accounts_route', ?)`).run(order.id, round2(input.amount), paidOn, input.payment_method || 'Other',
    input.reference_number || null, input.notes ? String(input.notes).trim().slice(0, 500) : null, user.id, now, input.type, input.idempotency_key || null);
  const reportId = Number(info.lastInsertRowid);
  audit(user.id, 'payment_reported', 'order', order.id, { report_id: reportId, amount: round2(input.amount), type: input.type, method: input.payment_method || null, reference: input.reference_number || null, via: 'accounts_route', recorder_tier: user.tier });
  notifyAccounts(order, reportId, round2(input.amount), user);
  return reportId;
}

/** D-A: same reference / idempotency key already waiting or verified through the two-person check. */
function findReportedDuplicate(orderId, { idempotency_key, reference_number, amount }) {
  ensureSchema();
  if (idempotency_key) {
    const byKey = db.prepare("SELECT * FROM payment_reports WHERE order_id = ? AND idempotency_key = ? AND status != 'rejected'").get(orderId, idempotency_key);
    if (byKey) return byKey;
  }
  if (reference_number) {
    return db.prepare("SELECT * FROM payment_reports WHERE order_id = ? AND reference_number = ? AND amount = ? AND status != 'rejected'").get(orderId, reference_number, round2(amount)) || null;
  }
  return null;
}

function notifyAccounts(order, reportId, amount, user) {
  try {
    const { insertNotification } = require('../routes/notifications');
    const accounts = db.prepare("SELECT id FROM users WHERE tier = 'accounts' AND is_active = 1").all();
    for (const a of accounts) {
      insertNotification('payment_report_pending', 0, {
        entity_id: `${reportId}:${a.id}`, lead_id: order.lead_id, user_id: a.id, due_at: null,
        title: `Payment to verify: ${order.id}`,
        message: `${user.name || 'A Sales Engineer'} recorded ₹${amount.toLocaleString('en-IN')} received on order ${order.id}. Check it against the bank and verify or reject.`,
      });
    }
  } catch (_) { /* notifications are best effort */ }
}

/** Accounts / management verify or reject a reported payment. Never one's own report. */
function reviewReport(reportId, input, user) {
  ensureSchema();
  const r = db.prepare('SELECT * FROM payment_reports WHERE id = ?').get(reportId);
  if (!r) return { status: 404, body: { error: 'Payment report not found' } };
  if (r.status !== 'pending') return { status: 409, body: { error: `This payment was already ${r.status}` } };
  if (r.reported_by === user.id) return { status: 403, body: { error: 'You cannot verify a payment you recorded yourself' } };
  // 5 Dec 2026 (owner): payment verification is its own matrix right (also reached from the Finance panel).
  if (!require('./rbac-discount-engine').checkModulePermission(user, 'payment_verification', 'A')) return { status: 403, body: { error: 'Verifying payments needs the Payment verification (Approve) right', code: 'MODULE_PERMISSION_DENIED' } };
  const decision = input.decision;
  if (!['verify', 'reject'].includes(decision)) return { status: 400, body: { error: "decision must be 'verify' or 'reject'" } };
  const note = String(input.note || '').trim().slice(0, 500);
  if (decision === 'reject' && !note) return { status: 400, body: { error: 'Give the reason for rejecting (for example "not found in bank statement")' } };
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(r.order_id);
  if (!order) return { status: 404, body: { error: 'Order not found' } };
  const now = Date.now();
  if (decision === 'reject') {
    db.prepare("UPDATE payment_reports SET status = 'rejected', reviewed_by = ?, reviewed_at = ?, review_note = ? WHERE id = ?").run(user.id, now, note, r.id);
    audit(user.id, 'payment_report_rejected', 'order', r.order_id, { report_id: r.id, amount: r.amount, reason: note });
    notifyReporter(order, r, 'rejected', note);
    return { status: 200, body: summary(order) };
  }
  const { exceedsPayable } = require('./order-balance');
  if (exceedsPayable(order, verifiedPaid(order.id), r.amount)) {
    return { status: 400, body: { error: 'Verifying this would take payments above the order total incl. GST', code: 'EXCEEDS_PAYABLE' } };
  }
  const already = verifiedPaid(order.id);
  db.transaction(() => {
    const p = db.prepare(`INSERT INTO order_payments (order_id, amount, type, payment_method, reference_number, payment_date, idempotency_key, notes, recorded_by, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(order.id, String(r.amount), r.payment_type || (already > 0 ? 'balance' : 'advance'), r.payment_method, r.reference_number,
      r.payment_date, r.idempotency_key || `payment-report-${r.id}`, [r.notes, note ? `Verified: ${note}` : 'Verified by Accounts'].filter(Boolean).join(' | '), user.id, now);
    db.prepare("UPDATE payment_reports SET status = 'verified', reviewed_by = ?, reviewed_at = ?, review_note = ?, payment_id = ? WHERE id = ?")
      .run(user.id, now, note || null, Number(p.lastInsertRowid), r.id);
  })();
  try { require('../routes/accounts').recomputeOrderPaymentStatus(order.id, user.id); } catch (_) {}
  audit(user.id, 'payment_report_verified', 'order', r.order_id, { report_id: r.id, amount: r.amount, recorded_by: r.reported_by, verified_by: user.id });
  notifyReporter(order, r, 'verified', note);
  // D1 (13 Dec 2026): when this verified money ends the Sales Engineer's part (Super Admin rule) the hand-over happens now, once.
  try { require('./payment-plan-auto').evaluateHandover(order.id, user); } catch (_) { /* never blocks the payment */ }
  // D-A: a payment entered on the Accounts screen tells the lead owner only once it is verified.
  if (r.source === 'accounts_route') {
    try {
      const lead = db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(order.lead_id);
      const pid = db.prepare('SELECT payment_id FROM payment_reports WHERE id = ?').get(r.id).payment_id;
      if (lead && lead.owner_id) require('../routes/notifications').notifyPaymentRecorded(order, r.amount, r.payment_type || 'advance', lead.owner_id, pid);
    } catch (_) { /* notifications are best effort */ }
  }
  // 1 Dec 2026: the first verified payment sends the order confirmation (details, specifications, terms, PDF).
  try { require('./order-confirmation').afterPaymentVerified(order.id, user); } catch (_) { /* never blocks the payment */ }
  const customerMessage = require('./customer-touchpoints').notifyCustomer('payment_received', {
    leadId: order.lead_id, entityType: 'payment_report', entityId: String(r.id), order: order.id,
    amount: Number(r.amount).toLocaleString('en-IN'), userId: user.id });
  return { status: 200, body: { ...summary(db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id)), customer_message: customerMessage } };
}

function notifyReporter(order, r, outcome, note) {
  try {
    const { insertNotification } = require('../routes/notifications');
    insertNotification(outcome === 'verified' ? 'payment_report_verified' : 'payment_report_rejected', 0, {
      entity_id: `${r.id}`, lead_id: order.lead_id, user_id: r.reported_by, due_at: null,
      title: outcome === 'verified' ? `Payment verified: ${order.id}` : `Payment rejected: ${order.id}`,
      message: outcome === 'verified'
        ? `Accounts verified ₹${Number(r.amount).toLocaleString('en-IN')} on order ${order.id}.`
        : `Accounts rejected ₹${Number(r.amount).toLocaleString('en-IN')} on order ${order.id}: ${note}`,
    });
  } catch (_) {}
}

function getInstalment(id) {
  ensureSchema();
  return db.prepare('SELECT * FROM order_payment_plan WHERE id = ?').get(id);
}

/** Customer promised to pay on a date: moves the engineer's follow-up only. */
function setPromise(inst, input, user) {
  const ts = new Date(String(input.promise_date || '') + (String(input.promise_date || '').length === 10 ? 'T10:00:00+05:30' : '')).getTime();
  if (!Number.isFinite(ts) || ts < istStartOfDay(Date.now())) return { status: 400, body: { error: 'Enter the date the customer promised (today or later)' } };
  const note = String(input.note || '').trim().slice(0, 300) || null;
  db.prepare('UPDATE order_payment_plan SET promise_date = ?, promise_note = ?, updated_at = ? WHERE id = ?').run(ts, note, Date.now(), inst.id);
  movePaymentCall(inst.id, ts);
  audit(user.id, 'payment_promise_recorded', 'order', inst.order_id, { instalment_id: inst.id, promise_date: ts, note });
  return { status: 200, body: { ok: true } };
}

/** The open "Payment follow-up call" of an instalment (services/payment-calls.js, marker [PAY:id]) moves to 10:00 on `ts`. */
function movePaymentCall(instId, ts) {
  const IST = 5.5 * 3600000; const d = new Date(Number(ts) + IST);
  const at = Math.max(Date.now(), Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 10, 0) - IST);
  try {
    db.prepare(`UPDATE tasks SET due_at = ?, due_date = ?, status = 'scheduled', updated_at = ? WHERE type = 'Payment Follow-up Call' AND status IN ('open','scheduled','overdue')
      AND instr(COALESCE(notes, ''), ?) > 0`).run(at, new Date(at + IST).toISOString().slice(0, 10), Date.now(), `[PAY:${instId}]`);
  } catch (_) { /* tasks table missing in a bare test DB */ }
}

const parseDay = (v) => new Date(String(v || '') + (String(v || '').length === 10 ? 'T10:00:00+05:30' : '')).getTime();

/**
 * The customer will pay only part of an instalment (owner, 30 Oct 2026): "I will pay ₹X on <date>, the rest later".
 * The instalment keeps what is already paid plus ₹X and is promised for that date; the balance either becomes a new
 * instalment on its own date (balance: 'new_date') or is added to the next unpaid instalment (balance: 'next').
 * The plan total never changes. Paying the full open amount on a later date is a plain promise (setPromise).
 * The Branch Head is told, since the customer's terms changed.
 */
function reschedule(inst, input, user) {
  ensureSchema();
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(inst.order_id);
  const plan = order ? getPlan(order) : [];
  const cur = plan.find((p) => p.id === inst.id);
  if (!cur || cur.status === 'paid') return { status: 400, body: { error: 'This instalment is already paid' } };
  const amount = round2(input.amount);
  if (!(amount > 0)) return { status: 400, body: { error: 'Enter the amount the customer will pay' } };
  if (amount > cur.remaining + TOLERANCE) return { status: 400, body: { error: `The open amount of this instalment is ₹${cur.remaining.toLocaleString('en-IN')}; to collect more, record the payment instead` } };
  const payOn = parseDay(input.pay_date);
  if (!Number.isFinite(payOn) || payOn < istStartOfDay(Date.now())) return { status: 400, body: { error: 'Enter the date the customer will pay (today or later)' } };
  const note = String(input.note || '').trim().slice(0, 300) || null;
  if (amount >= cur.remaining - TOLERANCE) return setPromise(inst, { promise_date: input.pay_date, note }, user);

  const balance = round2(cur.remaining - amount);
  const mode = input.balance === 'next' ? 'next' : (input.balance === 'new_date' ? 'new_date' : null);
  if (!mode) return { status: 400, body: { error: 'Say when the balance will be paid: on a new date, or with the next instalment' } };
  const next = plan.find((p) => p.seq > cur.seq && p.status !== 'paid');
  let balanceOn = null;
  if (mode === 'next' && !next) return { status: 400, body: { error: 'There is no later instalment: choose a date for the balance' } };
  if (mode === 'new_date') {
    balanceOn = parseDay(input.balance_date);
    if (!Number.isFinite(balanceOn) || balanceOn < payOn) return { status: 400, body: { error: 'Enter the balance date (on or after the promised payment date)' } };
    const maxRows = plan.length > require('./salesman-discount-rule').MAX_INSTALMENTS ? 12 : require('./salesman-discount-rule').MAX_INSTALMENTS;
    if (plan.length >= maxRows) return { status: 400, body: { error: `The plan already has ${maxRows} instalments (the most allowed): add the balance to the next instalment instead`, code: 'MAX_INSTALMENTS' } };
  }
  const now = Date.now();
  db.transaction(() => {
    db.prepare('UPDATE order_payment_plan SET amount = ?, pct = NULL, promise_date = ?, promise_note = ?, updated_at = ? WHERE id = ?')
      .run(round2(cur.paid + amount), payOn, note, now, cur.id);
    if (mode === 'next') {
      db.prepare('UPDATE order_payment_plan SET amount = amount + ?, pct = NULL, updated_at = ? WHERE id = ?').run(balance, now, next.id);
    } else {
      db.prepare('UPDATE order_payment_plan SET seq = seq + 1 WHERE order_id = ? AND seq > ?').run(inst.order_id, cur.seq);
      db.prepare(`INSERT INTO order_payment_plan (order_id, seq, label, amount, pct, due_type, due_date, milestone, created_by, created_at)
        VALUES (?,?,?,?,NULL,'date',?,NULL,?,?)`).run(inst.order_id, cur.seq + 1, `${cur.label} (balance)`.slice(0, 80), balance, balanceOn, user.id, now);
    }
  })();
  movePaymentCall(cur.id, payOn);
  const detail = { instalment_id: cur.id, label: cur.label, pay_amount: amount, pay_date: payOn, balance, balance_mode: mode, balance_date: balanceOn, next_instalment_id: next ? next.id : null, note };
  audit(user.id, 'payment_instalment_rescheduled', 'order', inst.order_id, detail);
  const lead = order && db.prepare('SELECT * FROM leads WHERE id = ?').get(order.lead_id);
  const day = (ts) => new Date(ts + 5.5 * 3600000).toISOString().slice(0, 10);
  notifyManagers(lead, ['branch_head'], 'collection_rescheduled', `${cur.id}:resched:${now}`, `Payment rescheduled: ${inst.order_id}`,
    `${user.name || 'The Sales Engineer'}: the customer will pay ₹${amount.toLocaleString('en-IN')} of "${cur.label}" on ${day(payOn)}; the balance ₹${balance.toLocaleString('en-IN')} ${mode === 'next' ? `is added to "${next.label}"` : `is due on ${day(balanceOn)}`}.${note ? ` Note: ${note}` : ''}`);
  return { status: 200, body: summary(db.prepare('SELECT * FROM orders WHERE id = ?').get(inst.order_id)) };
}

/** Customer disputes the instalment: the Branch Head is told straight away. */
function raiseDispute(inst, input, user) {
  const note = String(input.note || '').trim().slice(0, 500);
  if (!note) return { status: 400, body: { error: 'Describe the dispute (what the customer says)' } };
  const now = Date.now();
  db.prepare('UPDATE order_payment_plan SET dispute_note = ?, disputed_at = ?, updated_at = ? WHERE id = ?').run(note, now, now, inst.id);
  audit(user.id, 'payment_dispute_raised', 'order', inst.order_id, { instalment_id: inst.id, note });
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(inst.order_id);
  const lead = order && db.prepare('SELECT * FROM leads WHERE id = ?').get(order.lead_id);
  notifyManagers(lead, ['branch_head'], 'collection_dispute', `${inst.id}:dispute:${now}`, `Payment dispute: ${inst.order_id}`,
    `${user.name || 'The Sales Engineer'} reports a dispute on "${inst.label}" (₹${Number(inst.amount).toLocaleString('en-IN')}) for order ${inst.order_id}: ${note}`);
  return { status: 200, body: { ok: true } };
}

function managersFor(lead, tiers) {
  if (!lead) return [];
  const found = db.prepare(`SELECT id FROM users WHERE is_active = 1 AND tier IN (${tiers.map(() => '?').join(',')})
    AND (lower(trim(state)) = lower(trim(?)) OR lower(trim(branch)) = lower(trim(?)))`).all(...tiers, lead.state || '', lead.branch || '');
  // No manager of that role covers the customer (two-panel model, 2 Nov 2026): the Super Admins are told instead.
  return found.length ? found : db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'super_admin'").all();
}
function notifyManagers(lead, tiers, type, entityId, title, message) {
  try {
    const { insertNotification } = require('../routes/notifications');
    const ids = managersFor(lead, tiers).map((u) => u.id);
    ids.forEach((uid) => insertNotification(type, 0, { entity_id: `${entityId}:${uid}`, lead_id: lead.id, user_id: uid, due_at: null, title, message }));
    return ids;
  } catch (_) { return []; }
}

/** The engineer's open instalments: overdue, due within the reminder window, or with a promise date. */
function myCollections(user, now = Date.now()) {
  ensureSchema();
  const orders = db.prepare(`SELECT o.*, l.name AS lead_name, l.company AS lead_company, l.phone AS lead_phone, l.owner_id AS lead_owner_id
    FROM orders o JOIN leads l ON l.id = o.lead_id WHERE l.owner_id = ?`).all(user.id);
  const cfg = getConfig();
  const todayStart = istStartOfDay(now);
  const horizon = todayStart + (cfg.reminder_days_before + 1) * DAY;
  const items = [];
  const handover = require('./sales-handover');
  for (const o of orders) {
    if (handover.handedOver(o)) continue; // 12 Dec 2026: the remaining follow-up belongs to the configured owner now
    for (const inst of getPlan(o, now)) {
      if (inst.status === 'paid' || inst.status === 'waiting_milestone') continue;
      const followOn = inst.promise_date && inst.promise_date >= todayStart ? inst.promise_date : inst.effective_due;
      // Money still counts as due this week even when the customer promised a later date; the
      // promise only moves when the engineer is asked to follow up (follow_on).
      const dueInWindow = inst.effective_due && inst.effective_due < horizon;
      const promisedInWindow = inst.promise_date && inst.promise_date < horizon;
      if (!(inst.status === 'overdue' || dueInWindow || promisedInWindow)) continue;
      items.push({
        instalment_id: inst.id, order_id: o.id, lead_id: o.lead_id,
        customer: o.lead_company ? `${o.lead_name} · ${o.lead_company}` : o.lead_name, phone: o.lead_phone,
        label: inst.label, remaining: inst.remaining, due: inst.effective_due, follow_on: followOn,
        status: inst.status, days_overdue: inst.days_overdue, promise_date: inst.promise_date, disputed: Boolean(inst.disputed_at),
      });
    }
  }
  items.sort((a, b) => (a.follow_on || 0) - (b.follow_on || 0));
  const total = (pred) => round2(items.filter(pred).reduce((s, i) => s + i.remaining, 0));
  return {
    items,
    due_this_week: total((i) => i.status !== 'overdue'),
    overdue: total((i) => i.status === 'overdue'),
    count: items.length,
    config: cfg,
  };
}

/** Payment reports waiting for Accounts, limited to orders the user may see. */
function verificationQueue(isVisible) {
  ensureSchema();
  return db.prepare(`SELECT r.*, u.name AS reported_by_name, o.lead_id, l.name AS lead_name, l.company AS lead_company
    FROM payment_reports r JOIN orders o ON o.id = r.order_id LEFT JOIN leads l ON l.id = o.lead_id
    LEFT JOIN users u ON u.id = r.reported_by WHERE r.status = 'pending' ORDER BY r.reported_at`).all()
    .filter((r) => isVisible(r))
    .map((r) => ({ ...r, proof_path: undefined, has_proof: Boolean(r.proof_path), proof_kind: r.proof_path ? (/\.pdf$/i.test(r.proof_path) ? 'pdf' : 'image') : null }));
}

/** Reminders and escalations. Idempotent per instalment and step (collection_followups). */
function runCollectionsSweep(now = Date.now()) {
  ensureSchema();
  const { insertNotification } = require('../routes/notifications');
  const cfg = getConfig();
  const todayStart = istStartOfDay(now);
  const once = (instId, kind) => {
    try { db.prepare('INSERT INTO collection_followups (instalment_id, kind, created_at) VALUES (?,?,?)').run(instId, kind, now); return true; }
    catch (_) { return false; }
  };
  const orders = db.prepare('SELECT DISTINCT o.* FROM orders o JOIN order_payment_plan p ON p.order_id = o.id').all();
  const out = { reminders: 0, due_today: 0, escalated_branch: 0, escalated_state: 0 };
  for (const o of orders) {
    const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(o.lead_id);
    if (!lead) continue;
    // 12 Dec 2026: after the Sales Engineer's part is done (Super Admin rule) reminders go to the remaining-payment owner.
    let to = lead.owner_id ? [lead.owner_id] : [];
    try { const h = require('./sales-handover').status(o); if (h.handed_over) to = h.follow_up_owner_ids; } catch (_) { /* keep the engineer */ }
    for (const inst of getPlan(o, now)) {
      if (inst.status === 'paid' || !inst.effective_due) continue;
      const due = istStartOfDay(inst.effective_due);
      const amountText = `₹${inst.remaining.toLocaleString('en-IN')}`;
      if (to.length && todayStart >= due - cfg.reminder_days_before * DAY && todayStart < due && once(inst.id, 'reminder')) {
        for (const uid of to) insertNotification('collection_reminder', 0, { entity_id: `${inst.id}:reminder${uid === lead.owner_id ? '' : `:${uid}`}`, lead_id: lead.id, user_id: uid, due_at: inst.effective_due,
          title: `Remind customer: ${inst.label} ${amountText} due ${istDay(inst.effective_due)}`, message: `Order ${o.id} (${lead.name}): ${inst.label} of ${amountText} falls due on ${istDay(inst.effective_due)}.` });
        out.reminders++;
      }
      if (to.length && todayStart >= due && once(inst.id, 'due')) {
        for (const uid of to) insertNotification('collection_due', 0, { entity_id: `${inst.id}:due${uid === lead.owner_id ? '' : `:${uid}`}`, lead_id: lead.id, user_id: uid, due_at: inst.effective_due,
          title: `Collect today: ${inst.label} ${amountText}`, message: `Order ${o.id} (${lead.name}): ${inst.label} of ${amountText} is due${todayStart > due ? ' (overdue)' : ' today'}.` });
        out.due_today++;
      }
      const overdueDays = Math.floor((todayStart - due) / DAY);
      if (overdueDays >= cfg.escalation_days[0] && once(inst.id, 'escalate_branch')) {
        notifyManagers(lead, ['branch_head'], 'collection_escalated', `${inst.id}:branch`, `Overdue payment ${overdueDays} days: ${o.id}`,
          `${inst.label} of ${amountText} on order ${o.id} (${lead.name}) is ${overdueDays} days overdue.`);
        audit(null, 'collection_escalated', 'order', o.id, { instalment_id: inst.id, level: 'branch_head', days_overdue: overdueDays });
        out.escalated_branch++;
      }
      if (overdueDays >= cfg.escalation_days[1] && once(inst.id, 'escalate_state')) {
        notifyManagers(lead, ['state_head'], 'collection_escalated', `${inst.id}:state`, `Overdue payment ${overdueDays} days: ${o.id}`,
          `${inst.label} of ${amountText} on order ${o.id} (${lead.name}) is ${overdueDays} days overdue.`);
        audit(null, 'collection_escalated', 'order', o.id, { instalment_id: inst.id, level: 'state_head', days_overdue: overdueDays });
        out.escalated_state++;
      }
    }
  }
  // D1 (13 Dec 2026): plans for new orders without one, and hand-overs not yet written (services/payment-plan-auto.js).
  try { out.plan_auto = require('./payment-plan-auto').sweep(); } catch (e) { out.plan_auto_error = e.message; }
  return out;
}

/**
 * FT-2: builds an order's payment plan from an approved payment-terms template, through savePlan
 * (same validation, rounding and audit as a hand-made plan). Idempotent: an order that already
 * has a plan is left exactly as it is. Not wired to any button yet (fast-track step 4).
 */
function createPlanFromTemplate(orderId, templateId, user) {
  ensureSchema();
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!order) return { status: 404, body: { error: 'Order not found' } };
  const template = require('./payment-terms-templates').getTemplate(templateId);
  if (!template) return { status: 404, body: { error: 'Payment-terms template not found' } };
  const existing = db.prepare('SELECT COUNT(*) n FROM order_payment_plan WHERE order_id = ?').get(order.id).n;
  if (existing > 0) return { status: 200, body: { created: false, ...summary(order) } };
  // 13 Dec 2026: templates may also hold fixed amounts, a balance row and "N days after the order".
  const r = savePlan(order, {
    instalments: require('./payment-terms-templates').toInstalments(template, round2(orderPayable(order)), Number(order.order_date) || Date.now()),
  }, user);
  if (r.status !== 200) return r;
  audit(user.id, 'payment_plan_from_template', 'order', order.id, { template_id: template.id, template_name: template.name });
  return { status: 201, body: { created: true, template: { id: template.id, name: template.name }, ...r.body } };
}

module.exports = {
  reportAccountsRoutePayment,
  findReportedDuplicate,
  createPlanFromTemplate,
  ensureSchema, getConfig, getPlan, summary, savePlan, reportPayment, reviewReport, getInstalment,
  setPromise, reschedule, raiseDispute, myCollections, verificationQueue, runCollectionsSweep, MILESTONES, METHODS,
};
