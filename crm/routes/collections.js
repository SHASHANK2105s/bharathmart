// Collections API: payment plans (instalments), payments reported by the Sales Engineer and checked
// by Accounts, promise-to-pay and disputes, the engineer's collections list and the Accounts queue.
// Rules live in services/collections.js.
const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const db = require('../db');
const { requireAuth, requireModulePermission } = require('../middleware/auth');
const { MANAGEMENT_TIERS } = require('./leads');
const collections = require('../services/collections');
const { requireFinanceRight } = require('../middleware/finance-right');

const router = express.Router();
router.use(requireAuth);
// Super Admin audit G1 (doc 4, 9): "Accounts and payments" follows the editable permission matrix. View rights gate every
// route here, so removing "V" for a role in Setup takes effect without code changes. Every role these routes
// already allowed holds "V" by default; writes keep their own, more specific rules.
router.use(requireModulePermission('accounts_payments', 'V'));

const uploadPaths = require('../config/uploads');
const UPLOAD_ROOT = uploadPaths.UPLOAD_ROOT;
const PROOF_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/pdf': '.pdf' };
const proofUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = path.join(UPLOAD_ROOT, 'payment-proofs', String(req.params.id).replace(/[^A-Za-z0-9_-]/g, '_'));
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    // Server-generated name only; the client's file name is never used on disk.
    filename: (req, file, cb) => cb(null, `proof-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${PROOF_TYPES[file.mimetype]}`),
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => (PROOF_TYPES[file.mimetype] ? cb(null, true) : cb(new Error('Proof must be a JPEG, PNG, WebP image or a PDF'))),
});
const acceptProof = (req, res, next) => proofUpload.single('proof')(req, res, (err) => (err ? res.status(400).json({ error: err.message }) : next()));

const accountsTiers = () => require('./accounts').ACCOUNTS_TIERS;
const isAdmin = (u) => u.role === 'admin' || u.tier === 'super_admin';
function loadOrder(id) { return db.prepare('SELECT * FROM orders WHERE id = ?').get(id); }
function canSee(order, user) { return order && require('./orders').visibleOrder(order, user); }
/** Plan edits and payment reports: the engineer who owns the lead, or management with visibility. */
function canManage(order, user) {
  if (!canSee(order, user)) return false;
  // 24 Nov 2026: Accounts can set the instalment dates too (they hold the PO's payment terms; "No payment dates" queue).
  if (isAdmin(user) || MANAGEMENT_TIERS.includes(user.tier) || user.tier === 'accounts') return true;
  const lead = db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(order.lead_id);
  return Boolean(lead && lead.owner_id === user.id);
}
// 5 Dec 2026 (owner): payment verification is its own matrix right (payment_verification A; default = the same tiers).
const canVerify = (user) => isAdmin(user) || (accountsTiers().includes(user.tier) && require('../services/rbac-discount-engine').checkModulePermission(user, 'payment_verification', 'A'));

router.get('/orders/:id', (req, res) => {
  const order = loadOrder(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (!canSee(order, req.user)) return res.status(403).json({ error: 'This order is outside your access scope' });
  let handover = null; try { handover = require('../services/sales-handover').status(order); delete handover.follow_up_owner_ids; } catch (_) { handover = null; }
  // D1: when there is no plan yet, the reason and the templates that fit (the engineer chooses one when several fit).
  let planNeeded = null;
  try {
    const auto = require('../services/payment-plan-auto'); auto.ensureSchema();
    if (!db.prepare('SELECT 1 FROM order_payment_plan WHERE order_id = ?').get(order.id)) {
      const e = db.prepare("SELECT reason_code, reason FROM payment_plan_exceptions WHERE order_id = ? AND status = 'open'").get(order.id);
      planNeeded = { reason_code: e ? e.reason_code : null, reason: e ? e.reason : null, candidates: auto.candidatesFor(order) };
    }
  } catch (_) { planNeeded = null; }
  res.json({ ...collections.summary(order), handover, plan_needed: planNeeded, can_manage: canManage(order, req.user), can_verify: canVerify(req.user) });
});

router.put('/orders/:id/plan', (req, res) => {
  const order = loadOrder(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (!canManage(order, req.user)) return res.status(403).json({ error: 'Only the order owner or a manager can change the payment plan' });
  const r = collections.savePlan(order, req.body || {}, req.user);
  res.status(r.status).json(r.body);
});

// D1 (13 Dec 2026): automatic payment plan, exceptions, old-order correction and hand-over history (services/payment-plan-auto.js).
const planAuto = () => require('../services/payment-plan-auto');
router.get('/plan-needed', (req, res) => {
  res.json({ items: planAuto().planNeeded(req.user).filter((i) => canManage(loadOrder(i.order_id), req.user)) });
});
router.post('/orders/:id/plan-from-template', (req, res) => {
  const order = loadOrder(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (!canManage(order, req.user)) return res.status(403).json({ error: 'Only the order owner or a manager can choose the payment plan' });
  const r = planAuto().chooseTemplate(order.id, (req.body || {}).template_id, req.user);
  res.status(r.status).json(r.body);
});
router.get('/no-plan-orders', (req, res) => {
  if (!planAuto().canReconcile(req.user)) return res.status(403).json({ error: 'Only the Super Admin or Accounts sees this list' });
  res.json({ items: planAuto().noPlanOrders().filter((i) => canSee(loadOrder(i.order_id), req.user)) });
});
router.post('/orders/:id/plan-reconcile', (req, res) => {
  const order = loadOrder(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (!canSee(order, req.user)) return res.status(403).json({ error: 'This order is outside your access scope' });
  const r = planAuto().reconcile(order.id, req.body || {}, req.user);
  res.status(r.status).json(r.body);
});
router.get('/orders/:id/handover-history', (req, res) => {
  const order = loadOrder(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (!canSee(order, req.user)) return res.status(403).json({ error: 'This order is outside your access scope' });
  res.json(planAuto().handoverHistory(order.id));
});

router.post('/orders/:id/payments', requireFinanceRight('record_receipts', { accountsOnly: true }), acceptProof, (req, res) => {
  const order = loadOrder(req.params.id);
  const removeUpload = () => { if (req.file) { try { fs.unlinkSync(req.file.path); } catch (_) {} } };
  if (!order) { removeUpload(); return res.status(404).json({ error: 'Order not found' }); }
  if (!canManage(order, req.user)) { removeUpload(); return res.status(403).json({ error: 'Only the order owner or a manager can record a payment here' }); }
  const proofRel = req.file ? path.relative(UPLOAD_ROOT, req.file.path).split(path.sep).join('/') : null;
  const r = collections.reportPayment(order, req.body || {}, proofRel, req.user);
  if (r.status >= 400) removeUpload();
  res.status(r.status).json(r.body);
});

router.get('/reports/:id/proof', requireFinanceRight('verify_payments', { accountsOnly: true }), (req, res) => {
  collections.ensureSchema();
  const rep = db.prepare('SELECT * FROM payment_reports WHERE id = ?').get(req.params.id);
  if (!rep || !rep.proof_path) return res.status(404).json({ error: 'No proof attached' });
  const order = loadOrder(rep.order_id);
  if (!canSee(order, req.user) && !canVerify(req.user)) return res.status(404).json({ error: 'No proof attached' });
  // Only server-generated names under payment-proofs/<order>/ are ever served.
  if (!/^payment-proofs\/[A-Za-z0-9_-]+\/proof-\d+-[a-f0-9]{12}\.(jpg|png|webp|pdf)$/.test(rep.proof_path)) return res.status(404).json({ error: 'No proof attached' });
  const abs = uploadPaths.readPath(rep.proof_path);
  const inProofs = [UPLOAD_ROOT, uploadPaths.LEGACY_UPLOAD_ROOT].some((root) => abs.startsWith(path.join(root, 'payment-proofs')));
  if (!inProofs || !fs.existsSync(abs)) return res.status(404).json({ error: 'No proof attached' });
  res.sendFile(abs);
});

router.post('/reports/:id/review', requireFinanceRight('verify_payments', { accountsOnly: true }), (req, res) => {
  if (!canVerify(req.user)) return res.status(403).json({ error: 'Only Accounts or management can verify payments' });
  collections.ensureSchema();
  const rep = db.prepare('SELECT * FROM payment_reports WHERE id = ?').get(req.params.id);
  if (!rep) return res.status(404).json({ error: 'Payment report not found' });
  if (!canSee(loadOrder(rep.order_id), req.user)) return res.status(404).json({ error: 'Payment report not found' });
  const r = collections.reviewReport(Number(req.params.id), req.body || {}, req.user);
  res.status(r.status).json(r.body);
});

router.get('/verification-queue', requireFinanceRight('verify_payments', { accountsOnly: true }), (req, res) => {
  if (!canVerify(req.user)) return res.status(403).json({ error: 'Only Accounts or management can verify payments' });
  res.json({ reports: collections.verificationQueue((r) => canSee(loadOrder(r.order_id), req.user) && r.reported_by !== req.user.id) });
});

function instalmentFor(req, res) {
  const inst = collections.getInstalment(Number(req.params.id));
  if (!inst) { res.status(404).json({ error: 'Instalment not found' }); return null; }
  const order = loadOrder(inst.order_id);
  if (!canManage(order, req.user)) { res.status(403).json({ error: 'Only the order owner or a manager can update this instalment' }); return null; }
  return inst;
}
router.post('/instalments/:id/promise', (req, res) => {
  const inst = instalmentFor(req, res); if (!inst) return;
  const r = collections.setPromise(inst, req.body || {}, req.user);
  res.status(r.status).json(r.body);
});
// Customer pays part now and the rest later: splits the instalment (services/collections.js reschedule).
router.post('/instalments/:id/reschedule', (req, res) => {
  const inst = instalmentFor(req, res); if (!inst) return;
  const r = collections.reschedule(inst, req.body || {}, req.user);
  res.status(r.status).json(r.body);
});
router.post('/instalments/:id/dispute', (req, res) => {
  const inst = instalmentFor(req, res); if (!inst) return;
  const r = collections.raiseDispute(inst, req.body || {}, req.user);
  res.status(r.status).json(r.body);
});

// ---- Pending payments (1 Dec 2026, owner: "a Pending payments option: the outstanding amount, the last payment and
// what is needed to complete the payment, simple to handle"). One row per order with money still to come, for every
// order the person may see: the salesman's own, all for Accounts / management. Each row carries what a collector needs
// on one screen: outstanding, how much is waiting for the Accounts check, the last payment (verified, waiting or
// rejected, with mode and UTR), the next instalment (amount, due date, days overdue, promised date), whether the
// proforma invoice went out, the order confirmation, and the customer's phone. pay_to: the bank / UPI details for the
// reminder message (already printed on every quotation and invoice).
router.get('/pending', (req, res) => {
  const TOL = 1;
  const orders = db.prepare(`SELECT o.*, l.name AS lead_name, l.company AS lead_company, l.phone AS lead_phone, l.email AS lead_email, l.owner_id AS lead_owner_id, u.name AS owner_name
    FROM orders o JOIN leads l ON l.id = o.lead_id LEFT JOIN users u ON u.id = l.owner_id
    WHERE COALESCE(o.completion_status, '') <> 'cancelled' ORDER BY o.order_date DESC`).all().filter((o) => canSee(o, req.user));
  const hasOc = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'order_confirmations'").get();
  const items = [];
  for (const o of orders) {
    const s = collections.summary(o);
    if (!(s.payable > 0)) continue;
    const verified = (s.ledger || []).map((p) => ({ amount: Number(p.amount) || 0, date: p.payment_date || p.created_at, at: p.created_at, method: p.payment_method, ref: p.reference_number, status: 'verified' }));
    const reported = (s.reports || []).filter((r) => r.status !== 'verified').map((r) => ({ amount: Number(r.amount) || 0, date: r.payment_date || r.reported_at, at: r.reported_at, method: r.payment_method, ref: r.reference_number, status: r.status, note: r.review_note || null }));
    const last = [...verified, ...reported].sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0))[0] || null;
    const next = s.next_due;
    const pi = db.prepare('SELECT pi_number, grand_total, status, sent_at, created_at FROM proforma_invoices WHERE (order_id = ? OR (order_id IS NULL AND lead_id = ?)) AND status <> \'cancelled\' ORDER BY created_at DESC LIMIT 1').get(o.id, o.lead_id) || null;
    let oc = null; if (hasOc) { try { oc = db.prepare('SELECT id, status, created_at, responded_at FROM order_confirmations WHERE order_id = ? ORDER BY version DESC LIMIT 1').get(o.id) || null; } catch (_) { oc = null; } }
    const overdueAmt = (s.plan || []).filter((i) => i.status === 'overdue').reduce((a, i) => a + i.remaining, 0);
    const weekAmt = (s.plan || []).filter((i) => ['due_today', 'due_soon'].includes(i.status)).reduce((a, i) => a + i.remaining, 0);
    const state = s.balance_due <= TOL ? 'paid'
      : s.awaiting_check > 0 && s.balance_due - s.awaiting_check <= TOL ? 'awaiting'
      : overdueAmt > 0 ? 'overdue'
      : weekAmt > 0 ? 'due_soon'
      : !s.has_plan ? 'no_plan' : 'upcoming';
    items.push({
      order_id: o.id, lead_id: o.lead_id, customer: o.lead_name || '', company: o.lead_company || '', phone: o.lead_phone || '', email: o.lead_email || '', owner: o.owner_name || '',
      machine: o.item || '', order_date: o.order_date, delivery_date: o.agreed_delivery_date || null, stage: o.stage,
      payable: s.payable, received: s.received, balance: s.balance_due, awaiting: s.awaiting_check, overdue_amount: Math.round(overdueAmt), due_week_amount: Math.round(weekAmt),
      pct: s.payable > 0 ? Math.min(100, Math.round((s.received / s.payable) * 100)) : 0,
      last_payment: last,
      next_due: next ? { label: next.label, amount: next.remaining, due: next.effective_due, status: next.status, days_overdue: next.days_overdue, promise_date: next.promise_date, milestone: next.milestone_label, instalment_id: next.id } : null,
      has_plan: s.has_plan, state,
      proforma: pi ? { number: pi.pi_number, total: pi.grand_total, sent_at: pi.sent_at || null } : null,
      confirmation: oc,
    });
  }
  const rank = { overdue: 0, due_soon: 1, no_plan: 2, upcoming: 3, awaiting: 4, paid: 5 };
  items.sort((a, b) => rank[a.state] - rank[b.state] || (b.next_due && b.next_due.days_overdue || 0) - (a.next_due && a.next_due.days_overdue || 0) || b.balance - a.balance);
  const sum = (f) => Math.round(items.reduce((a, i) => a + f(i), 0));
  const lh = require('../services/quotation-letterhead').get();
  let upi = ''; try { upi = require('../services/proforma-invoice').getSettings().upi_id || ''; } catch (_) { upi = ''; }
  res.json({
    items,
    totals: { outstanding: sum((i) => i.balance), overdue: sum((i) => i.overdue_amount), due_week: sum((i) => i.due_week_amount), awaiting: sum((i) => i.awaiting),
      pending_orders: items.filter((i) => i.state !== 'paid').length, overdue_orders: items.filter((i) => i.state === 'overdue').length },
    pay_to: { company: lh.company_name || '', bank: lh.bank_name || '', branch: lh.bank_branch || '', account_name: lh.bank_account_name || lh.company_name || '', account_no: lh.bank_account_no || '', ifsc: lh.bank_ifsc || '', upi },
    can_verify: canVerify(req.user),
  });
});

// The signed-in engineer's collections: overdue, due within the reminder window, or promised.
router.get('/mine', (req, res) => {
  // can_verify comes from the same check the verify route uses, so the page never calls the
  // verification queue for a role that would get 403.
  res.json({ ...collections.myCollections(req.user), can_verify: canVerify(req.user) });
});

module.exports = router;
