const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const db = require('../db');
const { requireAuth, requireTier, requireModulePermission } = require('../middleware/auth');
const { visibleLeadsFilter, MANAGEMENT_TIERS, pickLeastLoadedStaff, markAssigned, stateServiceStaffIds } = require('./leads');
const { audit } = require('./auth');
const { notifyOrderApprovalEvent, notifyOrderEvent } = require('./notifications');
const { orderPaymentSummary } = require('./accounts');
const { saveBase64Signature, getSignatureFilePath } = require('../services/signature-storage');
const { createCommissionedMachine } = require('../services/machine-commissioning');
const { requireControlCentreContext } = require('../services/rbac-discount-engine');

const router = express.Router();
router.use(requireAuth);
router.use(requireControlCentreContext({
  order_management: 'production.orders',
  production_qc: 'production.qc',
  production_release: 'production.dispatch',
  dispatch_installation: 'production.dispatch',
  technical_data: 'production.technical',
}));
// 19 Dec 2026 (panel audit): "Production never sees prices, order values, payment terms or customer payments" (Production
// guide 2.12). The Production panel's own API kept to that; this router (order list, order page and the stage / dispatch
// answers Production gets back) sent the full order row with its money fields. For the Production tier every order in an
// answer loses them; the advance gate keeps "waiting / satisfied" without the payment rule. Counts and other data stay.
// 19 Dec 2026 (owner decision X3/X4): the same rule now covers Stores, the Support / Service Coordinator, the AMC
// Coordinator, the Service Engineer and the IT Administrator (services/money-visibility.js); they get the operational
// clearance (production release / dispatch: cleared or waiting) instead of amounts.
const moneyVisibility = require('../services/money-visibility');
const { withoutOrderMoney } = moneyVisibility;
router.use((req, res, next) => {
  if (moneyVisibility.hidesOrderMoney(req.user)) {
    const json = res.json.bind(res);
    res.json = (body) => json(withoutOrderMoney(body));
  }
  next();
});
const uploadPaths = require('../config/uploads');
const PO_UPLOAD_ROOT = process.env.NODE_ENV === 'test' && process.env.TEST_TEMP_ROOT && !process.env.UPLOAD_DIR
  ? path.join(process.env.TEST_TEMP_ROOT, 'uploads', 'orders', 'po')
  : uploadPaths.uploadPath('orders', 'po');
// Reads of stored PO / dispatch names: the PO root above, or (UPLOAD_DIR set) the pre-UPLOAD_DIR folder.
const storedOrderFile = (root, sub, name) => (process.env.UPLOAD_DIR ? uploadPaths.readPath('orders', sub, name) : path.join(root, name));

const UPLOAD_ROOT = uploadPaths.uploadPath('order-approvals');
const ALLOWED_UPLOAD_EXTS = ['.pdf', '.dwg', '.dxf', '.png', '.jpg', '.jpeg', '.doc', '.docx', '.xls', '.xlsx', '.txt'];
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = path.join(UPLOAD_ROOT, req.params.id, req.params.item);
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => {
      cb(null, `${Date.now()}-${file.originalname.replace(/[^a-zA-Z0-9.\-_]/g, '_')}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_UPLOAD_EXTS.includes(ext)) {
      return cb(new Error('Invalid file type. Allowed: PDF, DWG, DXF, PNG, JPG, Word, Excel, TXT'));
    }
    cb(null, true);
  },
});

const DISPATCH_UPLOAD_ROOT = uploadPaths.uploadPath('orders', 'dispatch');
const ALLOWED_DISPATCH_EXTS = ['.pdf', '.png', '.jpg', '.jpeg', '.doc', '.docx'];
const dispatchUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      fs.mkdirSync(DISPATCH_UPLOAD_ROOT, { recursive: true });
      cb(null, DISPATCH_UPLOAD_ROOT);
    },
    filename: (req, file, cb) => {
      cb(null, `${Date.now()}-${file.originalname.replace(/[^a-zA-Z0-9.\-_]/g, '_')}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_DISPATCH_EXTS.includes(ext)) {
      return cb(new Error('Invalid dispatch document type. Allowed: PDF, PNG, JPG, Word (doc/docx)'));
    }
    cb(null, true);
  },
});

const STAGES = ['Order Received', 'Production & Dispatch', 'Installation', 'After Sales Service', 'Installed'];

// Canonical machine-readable key for each display stage (used by API consumers instead of matching prose labels).
const STAGE_KEYS = {
  'Order Received': 'order_received',
  'Production & Dispatch': 'dispatched',
  'Installation': 'installed',
  'After Sales Service': 'after_sales',
  'Installed': 'installed',
};

function withStageKey(order) {
  return {
    ...order,
    stage_key: STAGE_KEYS[order.stage] || null,
    payment: orderPaymentSummary(order),
    // D-E: { required, satisfied, rule, message } - "Awaiting verified advance" on the order screen.
    advance_gate: require('../services/production-advance-gate').gateStatus(order),
    // 5 Dec 2026: Accounts' financial clearance { required, cleared, cleared_by_name, cleared_at, note }.
    financial_clearance: require('../services/order-release').clearanceStatus(order),
  };
}

// Stage 6A: Post-Order Technical Approval — gates leaving 'Order Received' until every
// mandatory item is approved (or explicitly marked not_required). "Order Confirmation" isn't
// a row here — an order can only exist via a won quotation (POST /quotations/:id/win), so
// it's already structurally guaranteed and shown as order metadata, not a stage to approve.
// Order matches the actual production handoff sequence: requirements are gathered, then
// layout/drawing/machine/utility are approved against them, then the customer signs off,
// then engineering freezes the spec.
const APPROVAL_ITEMS = [
  'technical_questionnaire',
  'machine_approval',
  'layout_approval',
  'utility_confirmation',
  'drawing_approval',
  'customer_signoff',
  'engineering_freeze',
];
const APPROVAL_STATUSES = ['pending', 'in_progress', 'submitted', 'approved', 'rejected', 'not_required'];
const { checkModulePermission } = require('../services/rbac-discount-engine');
const APPROVAL_TIERS = ['production', ...MANAGEMENT_TIERS];
const INSTALLATION_MGMT_TIERS = ['production', ...MANAGEMENT_TIERS, 'service_manager', 'amc_coordinator'];
// Role segregation (17 Nov 2026): a management tier may run installation steps only when the permission matrix gives it
// Dispatch & installation Edit or Approve (Sales Manager, Sales Head and AMC Coordinator have View only). The assigned
// installation engineer can always run their own job (checked separately at each route).
const managesInstallation = (u) => u.role === 'admin' || u.tier === 'super_admin'
  || (INSTALLATION_MGMT_TIERS.includes(u.tier) && (checkModulePermission(u, 'dispatch_installation', 'E') || checkModulePermission(u, 'dispatch_installation', 'A')));

const TECHNICAL_SPEC_FIELDS = [
  { key: 'technical_input', label: 'Machine / Model Specification' },
  { key: 'pouch_type', label: 'Packaging / Container Format' },
  { key: 'filling_range', label: 'Filling / Dosing Range' },
  { key: 'speed_ppm', label: 'Machine Speed / PPM Requirement', altKey: 'capacity_requirement' },
  { key: 'sealing_type', label: 'Sealing Mechanism' },
  { key: 'electrical_spec', label: 'Electrical / Power Utilities', altKey: 'utility_requirement' },
  { key: 'compressed_air', label: 'Compressed Air / Pneumatics' },
  { key: 'product_sample_details', label: 'Product Sample Characteristics' },
  { key: 'nitrogen_flushing', label: 'Nitrogen Flushing Utility' },
  { key: 'plant_layout_note', label: 'Plant Layout & Clearance Notes' },
];

function getTechnicalMissingFields(td) {
  const missing = [];
  if (!td) {
    return TECHNICAL_SPEC_FIELDS.map(f => f.label);
  }
  for (const field of TECHNICAL_SPEC_FIELDS) {
    const val = td[field.key];
    const altVal = field.altKey ? td[field.altKey] : null;
    const hasVal = (val && String(val).trim()) || (altVal && String(altVal).trim());
    if (!hasVal) {
      missing.push(field.label);
    }
  }
  return missing;
}

function orderOwner(order) {
  return db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(order.lead_id)?.owner_id || null;
}
function visibleOrder(order, user) {
  if (!order || !user) return false;
  if (!checkModulePermission(user, 'order_management', 'V') && !checkModulePermission(user, 'dispatch_installation', 'V')) {
    return false;
  }
  if (user.tier === 'production' || user.role === 'admin' || user.tier === 'super_admin') return true;
  if (user.tier === 'service_engineer' && order.installation_engineer_id === user.id) return true;
  return orderApprovalsVisible(order, user);
}

function userName(id) {
  if (!id) return null;
  const u = db.prepare('SELECT name FROM users WHERE id = ?').get(id);
  return u ? u.name : null;
}

function getApprovals(orderId) {
  const rows = db.prepare('SELECT * FROM order_approval_stages WHERE order_id = ?').all(orderId);
  const byItem = {};
  rows.forEach((r) => { byItem[r.item] = r; });
  const allFiles = db.prepare('SELECT * FROM order_approval_files WHERE order_id = ? ORDER BY created_at DESC').all(orderId);
  const approvals = { order_id: orderId };
  APPROVAL_ITEMS.forEach((item) => {
    const row = byItem[item] || { order_id: orderId, item, status: 'pending', notes: null, rejection_reason: null };
    const itemFiles = allFiles.filter((f) => f.item === item);
    approvals[item] = {
      ...row,
      submitted_by_name: userName(row.submitted_by),
      approved_by_name: userName(row.approved_by),
      rejected_by_name: userName(row.rejected_by),
      files: itemFiles,
      file_count: itemFiles.length,
    };
  });
  return approvals;
}

function pendingApprovalItems(orderId) {
  const approvals = getApprovals(orderId);
  return APPROVAL_ITEMS.filter((item) => !['approved', 'not_required'].includes(approvals[item].status));
}

function isFrozen(orderId) {
  const approvals = getApprovals(orderId);
  return approvals.engineering_freeze.status === 'approved';
}

router.get('/', (req, res) => {
  if (!checkModulePermission(req.user, 'order_management', 'V') && !checkModulePermission(req.user, 'dispatch_installation', 'V')) {
    return res.status(403).json({ error: 'Your role tier is not permitted to perform this action' });
  }
  let rows = db.prepare(`
    SELECT o.*, l.name as lead_name FROM orders o
    LEFT JOIN leads l ON l.id = o.lead_id
    ORDER BY o.order_date DESC
  `).all();
  if (req.user.tier !== 'production' && req.user.role !== 'admin' && req.user.tier !== 'super_admin') {
    const visibleLeadIds = new Set(require('./leads').readVisibleLeads(req.user, 'rowid').map((l) => l.id));
    rows = rows.filter((o) => visibleLeadIds.has(o.lead_id) || (req.user.tier === 'service_engineer' && o.installation_engineer_id === req.user.id));
  }
  // Payment status from the payments actually recorded, the same calculation as the Payments screen (18 Nov 2026:
  // orders whose stored status said "received" showed ₹0 paid and overdue on Payments).
  try {
    const { paymentState } = require('../services/order-balance');
    const paidBy = new Map();
    db.prepare('SELECT order_id, amount FROM order_payments').all().forEach((p) => paidBy.set(p.order_id, (paidBy.get(p.order_id) || 0) + (Number(p.amount) || 0)));
    // 23 Nov 2026: the figures behind the badge ("₹1.77 L due", "₹50,000 with Accounts") for roles that may see payments.
    const showMoney = checkModulePermission(req.user, 'accounts_payments', 'V');
    const awaitingBy = new Map();
    if (showMoney) { try { require('../services/collections').ensureSchema(); db.prepare("SELECT order_id, SUM(amount) s FROM payment_reports WHERE status = 'pending' GROUP BY order_id").all().forEach((r) => awaitingBy.set(r.order_id, Number(r.s) || 0)); } catch (_) { /* no reports table yet */ } }
    rows = rows.map((o) => {
      const st = paymentState(o, Math.round((paidBy.get(o.id) || 0) * 100) / 100);
      if (!st || !st.status) return o;
      const out = { ...o, payment_status: st.status };
      if (showMoney) Object.assign(out, { pay_payable: st.payable, pay_received: st.paid, pay_balance: st.balance, pay_awaiting: Math.round((awaitingBy.get(o.id) || 0) * 100) / 100 });
      return out;
    });
  } catch (_) { /* keep the stored status */ }
  res.json(rows.map(withStageKey));
});

// Human labels for the production-queue buckets — reused by both the KPI rollup and the flat
// work-queue's status/action columns below, so the two views of the same data never disagree.
const BUCKET_META = {
  awaiting_questionnaire: { status: 'Awaiting Technical Questionnaire', action: 'Start Technical Questionnaire' },
  questionnaire_in_progress: { status: 'Technical Questionnaire In Progress', action: 'Complete Technical Questionnaire' },
  layout_pending: { status: 'Layout Approval Pending', action: 'Approve Layout' },
  drawing_pending: { status: 'Drawing Approval Pending', action: 'Approve Drawing' },
  machine_pending: { status: 'Machine Approval Pending', action: 'Approve Machine Spec' },
  utility_pending: { status: 'Utility Confirmation Pending', action: 'Confirm Utility Requirement' },
  signoff_pending: { status: 'Awaiting Customer Sign-Off', action: 'Record Customer Sign-Off' },
  freeze_pending: { status: 'Awaiting Final Engineering Freeze', action: 'Approve Engineering Freeze' },
  rejected: { status: 'Blocked — Rejected', action: 'Resolve Rejection' },
  production_ready: { status: 'Production Ready', action: 'Advance Stage' },
};
// No dedicated "production SLA" setting exists anywhere in this app today — reusing the same
// 7-day first rung already used by the existing pending_payment reminder schedule
// (routes/notifications.js REMINDER_SCHEDULE) as the "Overdue" threshold, rather than inventing
// an unrelated new number. Disclosed here, not silently assumed.
const PRODUCTION_OVERDUE_DAYS = 7;

// GET /api/orders/production-queue — categorized "what needs my attention" for the
// Production tier, same computed-on-read style as leads.js's my-work and the Service
// Engineer portal's summary. Visible to production + management tiers only. Also returns a
// `kpis` rollup and a flat `queue` (order/customer/product/stage/status/waiting-time/action)
// for the Production Dashboard — same underlying buckets, just two views of the same data.
router.get('/production-queue',
  requireTier(...APPROVAL_TIERS),
  requireModulePermission('production_qc', 'V'),
  (req, res) => {
  const now = Date.now();
  const isScoped = req.user.tier !== 'production' && req.user.role !== 'admin';
  const visibleLeadIds = isScoped ? new Set(require('./leads').readVisibleLeads(req.user, 'rowid').map((l) => l.id)) : null;

  let orders = db.prepare(`
    SELECT o.*, l.name as lead_name FROM orders o LEFT JOIN leads l ON l.id = o.lead_id
    WHERE o.stage = 'Order Received'
  `).all().map(withStageKey);
  if (isScoped) orders = orders.filter((o) => visibleLeadIds.has(o.lead_id));

  const buckets = {
    awaiting_questionnaire: [], questionnaire_in_progress: [], layout_pending: [], drawing_pending: [],
    machine_pending: [], utility_pending: [], signoff_pending: [], rejected: [], freeze_pending: [], production_ready: [],
  };
  const queue = [];
  const waitingDays = (o) => Math.floor((now - o.order_date) / 86400000);
  const pushQueueRow = (o, bucketKey) => {
    const meta = BUCKET_META[bucketKey];
    queue.push({
      order_id: o.id, lead_name: o.lead_name, item: o.item, stage: o.stage, bucket: bucketKey,
      status: meta.status, action: meta.action, waiting_days: waitingDays(o),
    });
  };
  orders.forEach((o) => {
    const approvals = getApprovals(o.id);
    const withApprovals = { ...o, approvals };
    let bucketKey;
    if (APPROVAL_ITEMS.some((item) => approvals[item].status === 'rejected')) bucketKey = 'rejected';
    else if (approvals.engineering_freeze.status === 'approved') bucketKey = 'production_ready';
    else if (pendingApprovalItems(o.id).filter((i) => i !== 'engineering_freeze').length === 0) bucketKey = 'freeze_pending';
    else if (approvals.technical_questionnaire.status === 'pending') bucketKey = 'awaiting_questionnaire';
    else if (!['approved', 'not_required'].includes(approvals.technical_questionnaire.status)) bucketKey = 'questionnaire_in_progress';
    else if (!['approved', 'not_required'].includes(approvals.machine_approval.status)) bucketKey = 'machine_pending';
    else if (!['approved', 'not_required'].includes(approvals.layout_approval.status)) bucketKey = 'layout_pending';
    else if (!['approved', 'not_required'].includes(approvals.utility_confirmation.status)) bucketKey = 'utility_pending';
    else if (!['approved', 'not_required'].includes(approvals.drawing_approval.status)) bucketKey = 'drawing_pending';
    else if (!['approved', 'not_required'].includes(approvals.customer_signoff.status)) bucketKey = 'signoff_pending';
    else bucketKey = 'freeze_pending';
    buckets[bucketKey].push(withApprovals);
    pushQueueRow(o, bucketKey);
  });
  // Orders past 'Order Received' are already production-ready by definition (they cleared the gate to get there).
  let pastReceived = db.prepare(`SELECT o.*, l.name as lead_name FROM orders o LEFT JOIN leads l ON l.id = o.lead_id WHERE o.stage != 'Order Received'`)
    .all().map(withStageKey);
  if (isScoped) pastReceived = pastReceived.filter((o) => visibleLeadIds.has(o.lead_id));
  pastReceived.forEach((o) => {
    buckets.production_ready.push({ ...o, approvals: getApprovals(o.id) });
    queue.push({
      order_id: o.id, lead_name: o.lead_name, item: o.item, stage: o.stage, bucket: 'production_ready',
      status: o.stage === 'Installed' ? 'Installed' : `In Production — ${o.stage}`,
      action: o.stage === 'Installed' ? 'Complete' : 'Advance Stage', waiting_days: waitingDays(o),
    });
  });
  queue.sort((a, b) => b.waiting_days - a.waiting_days);

  const awaitingTechnicalApproval = buckets.awaiting_questionnaire.length + buckets.questionnaire_in_progress.length
    + buckets.layout_pending.length + buckets.drawing_pending.length + buckets.machine_pending.length
    + buckets.utility_pending.length + buckets.freeze_pending.length;
  const inProduction = pastReceived.filter((o) => o.stage !== 'Installed').length;
  const overdue = orders.filter((o) => waitingDays(o) >= PRODUCTION_OVERDUE_DAYS
    && !['rejected', 'production_ready'].includes(queue.find((q) => q.order_id === o.id)?.bucket)).length;

  res.json({
    kpis: {
      production_ready: buckets.production_ready.length,
      awaiting_technical_approval: awaitingTechnicalApproval,
      awaiting_customer_signoff: buckets.signoff_pending.length,
      blocked_on_hold: buckets.rejected.length,
      in_production: inProduction,
      overdue,
    },
    queue,
    ...buckets,
  });
});

router.get('/:id', (req, res) => {
  const order = db.prepare(`
    SELECT o.*, l.name as lead_name, l.phone as lead_phone, l.email as lead_email, l.state as lead_state, l.city as lead_city
    FROM orders o
    LEFT JOIN leads l ON l.id = o.lead_id
    WHERE o.id = ?
  `).get(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (!visibleOrder(order, req.user)) return res.status(403).json({ error: 'This order is outside your access scope' });
  res.json(withStageKey(order));
});

// Escalate a stalled order for management attention.
//
// This is deliberately NOT a stage mutation. Production owns the production/dispatch stages and
// Accounts owns payment, so a branch head escalating an order must not be able to move it forward
// -- only to raise it. The escalation is recorded as an audit event plus a notification, which is
// what "escalate" means for a management role here.
router.post('/:id/escalate', requireTier(...MANAGEMENT_TIERS), (req, res) => {
  const order = db.prepare(`SELECT o.*, l.name as lead_name FROM orders o LEFT JOIN leads l ON l.id = o.lead_id WHERE o.id = ?`).get(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  // Scope is enforced from the authenticated user, never from a caller-supplied id beyond the
  // route param -- visibleOrder is the same check GET /:id uses, so escalate cannot exceed read.
  if (!visibleOrder(order, req.user)) return res.status(403).json({ error: 'This order is outside your access scope' });
  if (order.completion_status === 'completed') return res.status(409).json({ error: 'Order is already completed' });

  const { reason } = req.body || {};
  const note = String(reason || '').trim() || 'Stalled order escalated by management';
  const now = Date.now();

  audit(req.user.id, 'order_escalated', 'order', order.id, { reason: note });

  // Notify the sales owner of the originating lead. `orders` has no owner column of its own, so
  // the owner is lead.owner_id. notifyOrderEvent only understands a fixed label vocabulary, so a
  // bespoke 'escalated' event would silently render as undefined -- use an existing label and put
  // the escalation detail in the audit trail, which is the durable record.
  try {
    const lead = db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(order.lead_id);
    if (lead && lead.owner_id) notifyOrderEvent({ ...order, escalation_note: note }, 'confirmed', lead.owner_id);
  } catch (_) { /* notification helper optional; the audit record is authoritative */ }

  res.json({ ok: true, order_id: order.id, escalated_at: now, reason: note });
});

router.get('/:id/po/download', (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  // X4: the customer's original PO carries prices; roles without order money use the manufacturing sheet / order page.
  if (moneyVisibility.hidesOrderMoney(req.user)) { try { require('./audit-log').audit(req.user.id, 'po_file_refused', 'order', order.id, { tier: req.user.tier }); } catch (_) { /* never blocks */ } return res.status(403).json({ error: 'The original customer PO contains prices and is not available to your role. Production uses the manufacturing sheet.', code: 'PO_PRICES_RESTRICTED' }); }
  if (!visibleOrder(order, req.user)) return res.status(403).json({ error: 'This order is outside your access scope' });
  if (!order.customer_po_file) return res.status(404).json({ error: 'Order has no attached PO file' });
  const filePath = storedOrderFile(PO_UPLOAD_ROOT, 'po', order.customer_po_file);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'PO file not found on disk' });
  }
  res.download(filePath, order.customer_po_file);
});

router.get('/:id/dispatch/download', (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (!visibleOrder(order, req.user)) return res.status(403).json({ error: 'This order is outside your access scope' });
  if (!order.dispatch_file) return res.status(404).json({ error: 'Order has no attached dispatch document' });
  const filePath = storedOrderFile(DISPATCH_UPLOAD_ROOT, 'dispatch', order.dispatch_file);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Dispatch document not found on disk' });
  }
  res.download(filePath, order.dispatch_file);
});

// 5 Dec 2026 (owner): Accounts verifies payments and gives the financial clearance (POST /:id/financial-clearance), but
// does not approve the order itself - the commercial approval is the State Head's / management's (order_management A,
// within the approver's financial_approval_limit). services/order-release.js.
const accountsUseClearance = (req, res, next) => (req.user && req.user.tier === 'accounts'
  ? res.status(403).json({ error: 'Accounts gives the financial clearance; the order itself is approved by the State Head or management.', code: 'USE_FINANCIAL_CLEARANCE' })
  : next());
router.post('/:id/confirm',
  accountsUseClearance,
  requireTier(...APPROVAL_TIERS),
  requireModulePermission('order_management', 'A'),
  (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (!visibleOrder(order, req.user)) return res.status(403).json({ error: 'This order is outside your access scope' });
  try { require('../services/sales-opportunity-workflow').assertOrderConfirmation(order); }
  catch (e) { return res.status(e.status || 500).json({ error: e.message, ...(e.code ? { code: e.code } : {}) }); }
  const poCheck = orderRelease().customerPoStatus(order);
  if (!poCheck.ok) return res.status(409).json({ error: poCheck.message, code: 'CUSTOMER_PO_REVIEW_REQUIRED', customer_po: poCheck });
  if (req.user.financial_approval_limit != null && req.user.role !== 'admin' && req.user.tier !== 'super_admin') {
    const finLimit = Number(req.user.financial_approval_limit);
    const orderVal = parseFloat(String(order.amount || '').replace(/[^0-9.]/g, '')) || 0;
    if (Number.isFinite(finLimit) && orderVal > finLimit) {
      return res.status(403).json({
        error: `Order value (${orderVal}) exceeds your financial approval limit (${finLimit}).`,
        code: 'EXCEEDS_FINANCIAL_APPROVAL_LIMIT',
        financial_approval_limit: finLimit,
        order_value: orderVal,
      });
    }
  }
  if (order.confirmation_status === 'confirmed') return res.status(200).json({ ...order, already_confirmed: true });
  // D1 (13 Dec 2026): no confirmation without a payment plan. The CRM tries to make it first (quotation plan / the one
  // fitting template); otherwise the order and its PO stay as they are and the exception waits for the Sales Engineer.
  const planAuto = require('../services/payment-plan-auto').autoPlan(order.id, req.user);
  if (planAuto.status === 'exception' || planAuto.status === 'missing') {
    return res.status(409).json({ error: `This order needs a payment plan before it can be confirmed. ${planAuto.reason || ''}`.trim(), code: 'PAYMENT_PLAN_REQUIRED', reason_code: planAuto.reason_code || null });
  }
  const now = Date.now();
  db.prepare("UPDATE orders SET confirmation_status = 'confirmed', confirmed_by = ?, confirmed_at = ?, updated_at = ? WHERE id = ?").run(req.user.id, now, now, order.id);
  try { require('../services/sales-opportunity-workflow').orderConfirmed(req.user, order); } catch (e) { console.error('[sales workflow] order confirmation hand-off failed', e.message); }
  audit(req.user.id, 'order_confirmed', 'order', order.id, { quote_id: order.quote_id });
  const ownerId = orderOwner(order);
  if (ownerId) notifyOrderEvent(order, 'confirmed', ownerId);
  // Spec 2.12 (3 Dec 2026): the Production team is told when an order is released to Production.
  try { require('../services/production-panel').notifyReleased(order, req.user.id); } catch (_) { /* never blocks the confirmation */ }
  const customerMessage = require('../services/customer-touchpoints').notifyCustomer('order_confirmed', {
    leadId: order.lead_id, entityType: 'order', entityId: order.id, order: order.id, product: order.item, userId: req.user.id });
  res.json({ ...db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id), already_confirmed: false, customer_message: customerMessage });
});

// 5 Dec 2026 (owner): the four separate steps before production - services/order-release.js.
const orderRelease = () => require('../services/order-release');
const sendSvc = (res, fn) => { try { res.json(fn()); } catch (e) { res.status(e.status || 500).json({ error: e.status ? e.message : 'Could not save the change', ...(e.code ? { code: e.code } : {}) }); if (!e.status) console.error('[orders release]', e); } };
router.get('/:id/release-checks', (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!order || !visibleOrder(order, req.user)) return res.status(404).json({ error: 'Order not found' });
  const checks = orderRelease().releaseChecks(order, pendingApprovalItems);
  res.json({ order_id: order.id, checks, ready: checks.every((c) => c.ok), financial_clearance: orderRelease().clearanceStatus(order),
    released_at: order.released_to_production_at || null,
    can_clear: checkModulePermission(req.user, 'financial_clearance', 'A'), can_approve: checkModulePermission(req.user, 'order_management', 'A') && req.user.tier !== 'accounts',
    can_release: checkModulePermission(req.user, 'production_release', 'A') });
});
router.post('/:id/financial-clearance', (req, res) => sendSvc(res, () => {
  const result = orderRelease().clearFinance(req.user, req.params.id, req.body || {});
  if (result && result.status === 'cleared') { try { require('../services/sales-opportunity-workflow').orderFinanciallyCleared(req.user, req.params.id); } catch (e) { console.error('[sales workflow] financial clearance hand-off failed', e.message); } }
  return result;
}));
router.post('/:id/financial-clearance/withdraw', (req, res) => sendSvc(res, () => {
  const result = orderRelease().withdrawClearance(req.user, req.params.id, req.body || {});
  try { require('../services/sales-opportunity-workflow').orderClearanceWithdrawn(req.user, req.params.id, req.body && req.body.reason); } catch (e) { console.error('[sales workflow] clearance withdrawal hand-off failed', e.message); }
  return result;
}));

// 12 Dec 2026 (Production brief §18/§27): Accounts' clearance for DISPATCH (clear | hold | withdraw, reason for hold/withdraw).
router.get('/:id/dispatch-clearance', (req, res) => sendSvc(res, () => {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!o || !visibleOrder(o, req.user)) { const e = new Error('Order not found'); e.status = 404; throw e; }
  return orderRelease().dispatchClearanceStatus(o.id);
}));
router.post('/:id/dispatch-clearance', (req, res) => sendSvc(res, () => orderRelease().decideDispatchClearance(req.user, req.params.id, req.body || {})));

router.patch('/:id/dispatch',
  requireTier(...APPROVAL_TIERS, 'purchase_stores'),
  requireModulePermission('dispatch_installation', ['E', 'A']),
  (req, res, next) => {
  dispatchUpload.any()(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message || 'Dispatch document upload error' });
    // 19 Dec 2026: a refused dispatch (not confirmed, production not running, ...) used to leave the uploaded file on disk.
    res.on('finish', () => { if (res.statusCode >= 400) for (const f of (req.files || [])) { try { fs.unlinkSync(f.path); } catch (_) { /* already gone */ } } });
    next();
  });
}, (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (!visibleOrder(order, req.user)) return res.status(403).json({ error: 'This order is outside your access scope' });
  if (order.dispatch_status === 'dispatched') {
    return res.status(200).json({ ...order, already_dispatched: true });
  }
  if (order.confirmation_status !== 'confirmed') return res.status(409).json({ error: 'Order confirmation is required before dispatch' });
  if (order.stage !== 'Production & Dispatch' || order.production_status !== 'in_progress') {
    return res.status(409).json({ error: 'Production must be in progress before recording dispatch' });
  }
  const pending = pendingApprovalItems(order.id);
  if (pending.length) {
    return res.status(409).json({
      error: 'Post-order technical approvals are still pending — dispatch cannot proceed',
      pending_approvals: pending,
    });
  }
  // Production panel (spec 2.12): once Production tracks the job, dispatch waits for "Ready for dispatch".
  const productionBlock = require('../services/production-panel').dispatchBlock(order.id);
  if (productionBlock) return res.status(409).json({ error: productionBlock, code: 'PRODUCTION_NOT_READY' });
  // 12 Dec 2026 (Production brief §18): optional dispatch clearance by Accounts and dispatch approval (Super Admin settings, default off).
  const v2Block = require('../services/production-v2').dispatchBlock(order.id);
  if (v2Block) return res.status(409).json({ error: v2Block.message, code: v2Block.code });
  const { dispatch_date, dispatch_reference, dispatch_carrier, dispatch_vehicle_number, dispatch_notes } = req.body || {};
  const date = dispatch_date ? new Date(dispatch_date).getTime() : Date.now();
  if (!Number.isFinite(date)) return res.status(400).json({ error: 'dispatch_date must be a valid date' });
  const uploadedFile = req.file || (req.files && req.files[0]);
  const dispatchFile = uploadedFile ? uploadedFile.filename : null;
  const now = Date.now();
  db.prepare(`UPDATE orders SET
    dispatch_status = 'dispatched',
    dispatch_date = ?,
    dispatch_reference = ?,
    dispatch_carrier = ?,
    dispatch_vehicle_number = ?,
    dispatch_notes = ?,
    dispatch_file = COALESCE(?, dispatch_file),
    production_status = 'complete',
    updated_at = ?
    WHERE id = ?`
  ).run(
    date,
    dispatch_reference ? String(dispatch_reference).trim() : null,
    dispatch_carrier ? String(dispatch_carrier).trim() : null,
    dispatch_vehicle_number ? String(dispatch_vehicle_number).trim() : null,
    dispatch_notes ? String(dispatch_notes).trim() : null,
    dispatchFile,
    now,
    order.id
  );
  audit(req.user.id, 'order_dispatched', 'order', order.id, {
    dispatch_date: date,
    dispatch_reference: dispatch_reference || null,
    dispatch_carrier: dispatch_carrier || null,
    dispatch_vehicle_number: dispatch_vehicle_number || null,
    has_dispatch_file: !!dispatchFile,
    dispatch_notes: dispatch_notes || null,
  });
  const ownerId = orderOwner(order);
  if (ownerId) notifyOrderEvent(order, 'dispatched', ownerId);
  res.json({ ...db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id), already_dispatched: false });
});

// 23 Dec 2026 (owner decision G): the OFFICIAL delivery - date + proof of delivery, recorded by authorised Production /
// Dispatch staff (services/delivery.js). It alone marks the order Delivered for the dealer, Production and AMC eligibility.
const deliveryUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => { const dir = require('../services/delivery').EVIDENCE_DIR(); fs.mkdirSync(dir, { recursive: true }); cb(null, dir); },
    filename: (req, file, cb) => cb(null, `${Date.now()}-${Math.random().toString(16).slice(2, 8)}-${require('../services/attachment-security').safeAttachmentName(file.originalname)}`),
  }),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: require('../services/attachment-security').uploadFilter(require('../services/delivery').EVIDENCE_EXTS),
});
router.post('/:id/delivery', (req, res) => {
  deliveryUpload.single('evidence')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'The file is larger than 10 MB' : err.code === 'FILE_TYPE_NOT_ALLOWED' ? err.message : 'Could not read the file', code: 'BAD_FILE' });
    const drop = () => { if (req.file) { try { fs.unlinkSync(req.file.path); } catch (_) { /* gone */ } } };
    if (req.file && !require('../services/attachment-security').keepIfGenuine(req.file)) return res.status(400).json({ error: 'The file content does not match its type', code: 'BAD_FILE' });
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
    if (!order) { drop(); return res.status(404).json({ error: 'Order not found' }); }
    if (!visibleOrder(order, req.user)) { drop(); return res.status(403).json({ error: 'This order is outside your access scope' }); }
    try { res.json({ ok: true, delivery: require('../services/delivery').record(req.user, order, req.body || {}, req.file || null) }); }
    catch (e) { drop(); res.status(e.status || 500).json({ error: e.status ? e.message : 'Could not record the delivery', code: e.code }); }
  });
});
router.get('/:id/delivery/evidence', (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (!visibleOrder(order, req.user)) return res.status(403).json({ error: 'This order is outside your access scope' });
  const p = require('../services/delivery').evidencePath(order);
  if (!p || !uploadPaths.isInsideUploads(p) || !fs.existsSync(p)) return res.status(404).json({ error: 'No proof of delivery on this order' });
  res.setHeader('Cache-Control', 'private, no-store');
  // Download name: letters, digits, dot, dash, underscore only (same rule as the other dealer files).
  res.download(path.resolve(p), String(order.delivery_evidence_name || path.basename(p)).replace(/[^a-zA-Z0-9.\-_]/g, '_').slice(-80));
});

router.post('/:id/installation', (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (!visibleOrder(order, req.user)) return res.status(403).json({ error: 'This order is outside your access scope' });

  const isAssignedEngineer = order.installation_engineer_id && order.installation_engineer_id === req.user.id;
  const isAuthorized = managesInstallation(req.user) || isAssignedEngineer;
  if (!isAuthorized) {
    return res.status(403).json({ error: 'Unauthorized to schedule installation' });
  }

  if (order.dispatch_status !== 'dispatched') {
    return res.status(409).json({ error: 'Dispatch must be recorded before scheduling installation' });
  }

  const date = new Date(req.body?.installation_date).getTime();
  if (!Number.isFinite(date)) return res.status(400).json({ error: 'A valid installation_date is required' });

  const isReschedule = order.installation_scheduled_date && order.installation_scheduled_date !== date;
  let history = [];
  try {
    history = JSON.parse(order.installation_reschedule_history || '[]');
    if (!Array.isArray(history)) history = [];
  } catch (_) {
    history = [];
  }

  const now = Date.now();
  if (isReschedule) {
    history.push({
      previous_date: order.installation_scheduled_date,
      new_date: date,
      rescheduled_at: now,
      rescheduled_by: req.user.id,
      reason: req.body?.reason || null,
    });
    db.prepare("UPDATE orders SET installation_scheduled_date = ?, installation_reschedule_history = ?, updated_at = ? WHERE id = ?")
      .run(date, JSON.stringify(history), now, order.id);
    audit(req.user.id, 'installation_rescheduled', 'order', order.id, {
      previous_date: order.installation_scheduled_date,
      new_date: date,
      reason: req.body?.reason || null,
    });
    const ownerId = orderOwner(order);
    if (ownerId) notifyOrderEvent(order, 'installation_rescheduled', ownerId);
    if (order.installation_engineer_id) notifyOrderEvent(order, 'installation_rescheduled', order.installation_engineer_id);
  } else {
    db.prepare("UPDATE orders SET installation_status = 'scheduled', installation_scheduled_date = ?, updated_at = ? WHERE id = ?")
      .run(date, now, order.id);
    audit(req.user.id, 'installation_scheduled', 'order', order.id, { installation_date: date });
    const ownerId = orderOwner(order);
    if (ownerId) notifyOrderEvent(order, 'installation_scheduled', ownerId);
  }
  res.json(db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id));
});

router.post('/:id/installation/assign',
  requireTier(...INSTALLATION_MGMT_TIERS),
  requireModulePermission('dispatch_installation', ['E', 'A']),
  (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (!visibleOrder(order, req.user)) return res.status(403).json({ error: 'This order is outside your access scope' });
  if (order.dispatch_status !== 'dispatched') {
    return res.status(409).json({ error: 'Order must be dispatched before assigning installation engineer' });
  }

  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(order.lead_id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });

  // Auto-assign or allow manual override
  const { engineer_id } = req.body || {};
  let engineerId = engineer_id;

  if (!engineerId) {
    // Auto-assign: pick least loaded service engineer for this state/product
    const candidateStaffIds = stateServiceStaffIds(lead.state, lead.product);
    const engineer = pickLeastLoadedStaff(null, candidateStaffIds);
    if (!engineer) {
      return res.status(409).json({ error: 'No available service engineers for this state/product' });
    }
    engineerId = engineer.id;
  } else {
    // Validate engineer exists and is service_engineer tier
    const engineer = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'staff' AND tier = 'service_engineer' AND is_active = 1").get(engineerId);
    if (!engineer) return res.status(400).json({ error: 'engineer_id must be an active Service Engineer' });
    // Check state/product compatibility
    const allowed = stateServiceStaffIds(lead.state, lead.product).includes(engineerId);
    if (!allowed) return res.status(400).json({ error: 'Engineer must be assigned to this state and product' });
  }

  const now = Date.now();
  const currentProgress = order.installation_progress_status === 'pending' ? 'assigned' : order.installation_progress_status;
  db.prepare("UPDATE orders SET installation_engineer_id = ?, installation_assigned_at = ?, installation_progress_status = ?, updated_at = ? WHERE id = ?")
    .run(engineerId, now, currentProgress, now, order.id);
  markAssigned(engineerId);
  audit(req.user.id, 'installation_assigned', 'order', order.id, { assigned_to: engineerId });
  notifyOrderEvent(order, 'installation_assigned', engineerId);
  res.json(db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id));
});

router.post('/:id/installation/start', (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (!visibleOrder(order, req.user)) return res.status(403).json({ error: 'This order is outside your access scope' });

  const isAssignedEngineer = order.installation_engineer_id && order.installation_engineer_id === req.user.id;
  const isManagement = managesInstallation(req.user);
  if (!isAssignedEngineer && !isManagement) {
    return res.status(403).json({ error: 'Only the assigned engineer or management can start installation' });
  }

  if (order.dispatch_status !== 'dispatched') {
    return res.status(409).json({ error: 'Installation cannot be started before dispatch' });
  }
  if (order.installation_status !== 'scheduled') {
    return res.status(409).json({ error: 'Installation must be scheduled before starting' });
  }
  if (!order.installation_engineer_id) {
    return res.status(409).json({ error: 'Installation must be assigned before starting' });
  }

  // Idempotency: already started
  if (order.installation_started_at || order.installation_progress_status === 'in_progress') {
    return res.status(200).json({ ...order, already_started: true });
  }

  const { gps_lat, gps_lng } = req.body || {};
  let lat = null;
  let lng = null;
  if (gps_lat !== undefined && gps_lat !== null) {
    lat = parseFloat(gps_lat);
    if (!Number.isFinite(lat)) return res.status(400).json({ error: 'Invalid gps_lat' });
  }
  if (gps_lng !== undefined && gps_lng !== null) {
    lng = parseFloat(gps_lng);
    if (!Number.isFinite(lng)) return res.status(400).json({ error: 'Invalid gps_lng' });
  }

  const now = Date.now();
  db.prepare("UPDATE orders SET installation_started_at = ?, installation_progress_status = 'in_progress', installation_gps_lat = ?, installation_gps_lng = ?, updated_at = ? WHERE id = ?")
    .run(now, lat, lng, now, order.id);
  audit(req.user.id, 'installation_started', 'order', order.id, {
    engineer_id: order.installation_engineer_id,
    gps_lat: lat,
    gps_lng: lng,
  });
  res.json({ ...db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id), already_started: false });
});

router.patch('/:id/installation/progress', (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (!visibleOrder(order, req.user)) return res.status(403).json({ error: 'This order is outside your access scope' });

  const isAssignedEngineer = order.installation_engineer_id && order.installation_engineer_id === req.user.id;
  const isManagement = managesInstallation(req.user);
  if (!isAssignedEngineer && !isManagement) {
    return res.status(403).json({ error: 'Only the assigned engineer or management can update progress' });
  }

  if (order.installation_status !== 'scheduled') {
    return res.status(409).json({ error: 'Installation must be scheduled before updating progress' });
  }
  if (!order.installation_started_at && order.installation_engineer_id) {
    return res.status(409).json({ error: 'Installation visit must be started before updating progress' });
  }

  const { progress_status, notes } = req.body || {};
  const validStatuses = ['assigned', 'in_progress', 'ready_for_signoff', 'completed'];

  if (!progress_status || !validStatuses.includes(progress_status)) {
    return res.status(400).json({ error: `progress_status must be one of: ${validStatuses.join(', ')}` });
  }

  const now = Date.now();
  const updatedNotes = notes !== undefined ? notes : order.installation_notes_by_engineer;
  db.prepare("UPDATE orders SET installation_progress_status = ?, installation_notes_by_engineer = ?, updated_at = ? WHERE id = ?")
    .run(progress_status, updatedNotes, now, order.id);
  audit(req.user.id, 'installation_progress_updated', 'order', order.id, { progress_status, notes: updatedNotes || null });
  res.json(db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id));
});

router.post('/:id/installation/sign-off', (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (!visibleOrder(order, req.user)) return res.status(403).json({ error: 'This order is outside your access scope' });

  const isAssignedEngineer = order.installation_engineer_id && order.installation_engineer_id === req.user.id;
  const isManagement = managesInstallation(req.user);
  if (!isAssignedEngineer && !isManagement) {
    return res.status(403).json({ error: 'Only the assigned engineer or management can record customer sign-off' });
  }

  if (order.installation_status !== 'scheduled') {
    return res.status(409).json({ error: 'Installation must be scheduled before sign-off' });
  }

  if (!order.installation_started_at && order.installation_engineer_id) {
    return res.status(409).json({ error: 'Installation visit must be started before customer sign-off' });
  }

  if (order.installation_customer_signoff_at) {
    return res.status(200).json({ ...order, already_signed_off: true });
  }

  const { customer_name, signoff_notes, signature_data } = req.body || {};
  let signaturePath = null;
  if (signature_data) {
    try {
      signaturePath = saveBase64Signature(signature_data, `inst-${order.id}`);
    } catch (sigErr) {
      console.warn('[installation-signoff] signature error:', sigErr.message);
    }
  }

  const now = Date.now();
  db.prepare("UPDATE orders SET installation_customer_signoff_by = ?, installation_customer_signoff_at = ?, installation_customer_signoff_name = ?, installation_customer_signoff_notes = ?, installation_signature_path = COALESCE(?, installation_signature_path), installation_progress_status = 'ready_for_signoff', updated_at = ? WHERE id = ?")
    .run(req.user.id, now, customer_name || null, signoff_notes || null, signaturePath, now, order.id);
  audit(req.user.id, 'installation_customer_signed_off', 'order', order.id, {
    customer_name: customer_name || null,
    signoff_notes: signoff_notes || null,
    signature_captured: !!signaturePath,
  });
  res.json({
    ...db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id),
    already_signed_off: false,
    signature_captured: !!signaturePath,
  });
});

router.get('/:id/installation/signature', (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (!visibleOrder(order, req.user)) return res.status(403).json({ error: 'This order is outside your access scope' });
  if (!order.installation_signature_path) return res.status(404).json({ error: 'No signature recorded for this installation' });
  const filePath = getSignatureFilePath(order.installation_signature_path);
  if (!filePath) return res.status(404).json({ error: 'Signature file not found on disk' });
  res.sendFile(filePath);
});

router.post('/:id/installation/complete', requireModulePermission('dispatch_installation', 'E'), (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (!visibleOrder(order, req.user)) return res.status(403).json({ error: 'This order is outside your access scope' });

  const isAssignedEngineer = order.installation_engineer_id && order.installation_engineer_id === req.user.id;
  const isManagement = managesInstallation(req.user);
  if (!isAssignedEngineer && !isManagement) {
    return res.status(403).json({ error: 'Only the assigned engineer or management can complete installation' });
  }

  if (order.installation_status === 'completed') {
    return res.status(200).json({ ...order, already_completed: true });
  }

  if (order.dispatch_status !== 'dispatched') {
    return res.status(409).json({ error: 'Dispatch must be recorded before completing installation' });
  }
  if (order.installation_status !== 'scheduled') {
    return res.status(409).json({ error: 'Installation must be scheduled first' });
  }

  // When an engineer is assigned, engineer visit / start is required before completion
  if (order.installation_engineer_id && !order.installation_started_at) {
    return res.status(409).json({ error: 'Installation must be started before completion' });
  }

  // Customer sign-off is required when engineer is assigned, unless management overrides
  if (order.installation_engineer_id && !order.installation_customer_signoff_at) {
    if (!INSTALLATION_MGMT_TIERS.includes(req.user.tier) && req.user.role !== 'admin') {
      return res.status(409).json({ error: 'Installation must have customer sign-off before completion' });
    }
  }

  const now = Date.now();
  const { installation_notes, photo_path, machine_serial_number } = req.body || {};
  if (machine_serial_number != null && typeof machine_serial_number !== 'string') {
    return res.status(400).json({ error: 'machine_serial_number must be text' });
  }
  const serialNumber = String(machine_serial_number || '').trim() || null;
  if (serialNumber && serialNumber.length > 120) {
    return res.status(400).json({ error: 'machine_serial_number must be 120 characters or fewer' });
  }
  const finalNotes = installation_notes || order.installation_notes_by_engineer || null;
  const finalPhoto = photo_path || order.installation_photo_path || null;

  let completion;
  try {
    completion = db.transaction(() => {
      const currentOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id);
      if (currentOrder.installation_status === 'completed') {
        const machine = db.prepare('SELECT * FROM machines WHERE order_id = ? ORDER BY created_at, id LIMIT 1').get(order.id);
        const warranty = machine
          ? db.prepare('SELECT * FROM warranties WHERE machine_id = ? ORDER BY created_at, id LIMIT 1').get(machine.id)
          : null;
        return { order: currentOrder, machine, warranty, alreadyCompleted: true };
      }
      if (currentOrder.dispatch_status !== 'dispatched' || currentOrder.installation_status !== 'scheduled') {
        return { error: 'Installation state changed; refresh the order and try again' };
      }

      const lead = db.prepare('SELECT product FROM leads WHERE id = ?').get(currentOrder.lead_id);
      const asset = createCommissionedMachine(db, {
        orderId: currentOrder.id,
        customerLeadId: currentOrder.lead_id,
        modelName: currentOrder.item || (lead && lead.product) || `Machine for order ${currentOrder.id}`,
        serialNumber,
        installationContext: finalNotes,
        now,
      });

      db.prepare("UPDATE orders SET installation_status = 'completed', installation_progress_status = 'completed', installation_completed_at = ?, installation_notes = ?, installation_photo_path = ?, stage = CASE WHEN stage = 'Installation' THEN 'After Sales Service' ELSE stage END, updated_at = ? WHERE id = ?")
        .run(now, finalNotes, finalPhoto, now, currentOrder.id);
      audit(req.user.id, 'installation_completed', 'order', currentOrder.id, {
        notes: finalNotes,
        photo_path: finalPhoto,
        engineer_id: currentOrder.installation_engineer_id || null,
        machine_id: asset.machine.id,
        warranty_id: asset.warranty.id,
      });
      return {
        order: db.prepare('SELECT * FROM orders WHERE id = ?').get(currentOrder.id),
        machine: asset.machine,
        warranty: asset.warranty,
        alreadyCompleted: false,
      };
    }).immediate();
  } catch (error) {
    if (error.code === 'MACHINE_SERIAL_CONFLICT') {
      return res.status(409).json({ error: error.message });
    }
    throw error;
  }
  if (completion.error) return res.status(409).json({ error: completion.error });
  if (!completion.alreadyCompleted) {
    const ownerId = orderOwner(completion.order);
    if (ownerId) notifyOrderEvent(completion.order, 'installation_completed', ownerId);
  }
  res.json({
    ...completion.order,
    already_completed: completion.alreadyCompleted,
    machine: completion.machine || null,
    warranty: completion.warranty || null,
  });
});

router.post('/:id/complete',
  requireTier(...APPROVAL_TIERS),
  requireModulePermission('production_qc', 'E'),
  (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (!visibleOrder(order, req.user)) return res.status(403).json({ error: 'This order is outside your access scope' });
  if (order.completion_status === 'completed') return res.status(200).json({ ...order, already_completed: true });
  if (order.installation_status !== 'completed' || order.stage !== 'Installed') return res.status(409).json({ error: 'Order can be completed only after installation and final stage completion' });
  const now = Date.now();
  db.prepare("UPDATE orders SET completion_status = 'completed', completed_by = ?, completed_at = ?, updated_at = ? WHERE id = ?").run(req.user.id, now, now, order.id);
  audit(req.user.id, 'order_completed', 'order', order.id, {});
  const ownerId = orderOwner(order);
  if (ownerId) notifyOrderEvent(order, 'completed', ownerId);
  res.json(db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id));
});

// Advancing production/dispatch/installation stage is a production-or-management action —
// same tiers already trusted with the 6A approval checklist (APPROVAL_TIERS), not a sales action.
router.patch('/:id',
  requireTier(...APPROVAL_TIERS),
  // Super Admin audit S8 (doc 4): each stage move is gated by the module that owns it - production release by
  // Production & QC, installation / after-sales / installed by Dispatch & installation. A single production-QC
  // gate for every move blocked State and Branch Heads (who hold dispatch & installation "E") from installation.
  (req, res, next) => {
    const target = req.body && req.body.stage;
    // 5 Dec 2026 (owner): the production release is its own right (production_release A; default = the Production team,
    // who held Production & QC Edit, the old gate here).
    if (target === 'Production & Dispatch') return requireModulePermission('production_release', 'A')(req, res, next);
    return requireModulePermission('dispatch_installation', 'E')(req, res, next);
  },
  (req, res) => {
  const { stage } = req.body;
  if (!STAGES.includes(stage)) return res.status(400).json({ error: 'Invalid stage' });
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!o) return res.status(404).json({ error: 'Order not found' });
  if (!orderApprovalsVisible(o, req.user)) return res.status(403).json({ error: 'This order is outside your access scope' });

  // Forward-only, one-step-at-a-time state machine. Found during the CRM-wide audit: this
  // previously validated only STAGES.includes(stage) plus the 6A gate for leaving the first
  // stage — nothing stopped an arbitrary jump to any other stage, including backwards. No
  // reopen/rework mechanism exists for order stage (unlike the 6A approval freeze, which has
  // its own explicit POST /:id/approvals/reopen) — none is invented here.
  const currentIdx = STAGES.indexOf(o.stage);
  const requestedIdx = STAGES.indexOf(stage);
  if (requestedIdx !== currentIdx + 1) {
    return res.status(409).json({
      error: currentIdx === STAGES.length - 1
        ? `This order is already at its final stage ('${o.stage}') — no further stage change is possible`
        : `Orders can only advance one stage at a time. Current stage: '${o.stage}'; next allowed stage: '${STAGES[currentIdx + 1]}'`,
    });
  }

  // 6A gate: production can't start until every post-order technical approval is signed off.
  if (o.stage === STAGES[0] && stage !== STAGES[0]) {
    if (o.confirmation_status !== 'confirmed') return res.status(409).json({ error: 'Order confirmation is required before production can start' });
    const poCheck = require('../services/order-release').customerPoStatus(o);
    if (!poCheck.ok) return res.status(409).json({ error: poCheck.message, code: 'CUSTOMER_PO_REVIEW_REQUIRED', customer_po: poCheck });
    const pending = pendingApprovalItems(o.id);
    if (pending.length) {
      return res.status(409).json({
        error: 'Post-order technical approvals are still pending — production cannot start yet',
        pending_approvals: pending,
      });
    }
    // D-E (decided by project management; reversible): checked after the existing gates, which are
    // unchanged. Only orders created while the setting was on carry the requirement.
    const gate = require('../services/production-advance-gate').gateStatus(o);
    if (gate.required && !gate.satisfied) {
      return res.status(409).json({ error: gate.message, code: 'AWAITING_VERIFIED_ADVANCE', rule: gate.rule });
    }
    // 5 Dec 2026 (owner): Accounts' financial clearance, for orders created while the setting was on.
    const fin = require('../services/order-release').clearanceStatus(o);
    if (fin.required && !fin.cleared) {
      return res.status(409).json({ error: 'Financial clearance by Accounts is required before production can start', code: 'AWAITING_FINANCIAL_CLEARANCE' });
    }
  }
  if (stage === 'Installation' && o.dispatch_status !== 'dispatched') {
    return res.status(409).json({ error: 'Dispatch must be recorded before installation can start' });
  }

  const productionStatus = stage === 'Production & Dispatch' ? 'in_progress' : stage === 'Installation' ? 'complete' : o.production_status;
  const installationStatus = stage === 'Installation' ? 'scheduled' : o.installation_status;
  db.prepare('UPDATE orders SET stage = ?, production_status = ?, installation_status = ?, updated_at = ? WHERE id = ?')
    .run(stage, productionStatus, installationStatus, Date.now(), o.id);
  audit(req.user.id, 'order_stage_changed', 'order', o.id, { previous_stage: o.stage, new_stage: stage });
  if (o.stage === STAGES[0] && stage === STAGES[1]) {
    try { const rel = require('../services/order-release'); rel.recordRelease(req.user, o, rel.releaseChecks(o, pendingApprovalItems)); } catch (e) { console.error('[order release audit]', e.message); }
  }
  res.json(withStageKey(db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id)));
});

// `production` (a cross-state manufacturing role, same as GET /orders already treats it) and
// super_admin see any order's approval progress unconditionally. Any other APPROVAL_TIERS
// member (state_head/branch_head/sales_manager, via the MANAGEMENT_TIERS spread) only sees it
// if the order's lead is within their own access scope — everyone else (a Salesperson reading
// their own order's status from Enquiry 360) needs the same. Found during the State Head Panel
// security audit: this used to grant blanket access to every APPROVAL_TIERS member regardless
// of state, letting a State Head read/mutate another state's order approvals.
function orderApprovalsVisible(order, user) {
  if (user.tier === 'production' || user.role === 'admin') return true;
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(order.lead_id);
  return !!lead && visibleLeadsFilter([lead], user).length > 0;
}

// -- Stage 6A: Post-Order Technical Approval --
router.get('/:id/approvals', (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!o) return res.status(404).json({ error: 'Order not found' });
  if (!orderApprovalsVisible(o, req.user)) return res.status(403).json({ error: 'This order is outside your access scope' });

  let technical_data = null;
  const tidsId = o.technical_data_id;
  const qId = o.quote_id || o.quotation_id;
  if (tidsId) {
    technical_data = db.prepare('SELECT * FROM technical_data WHERE id = ?').get(tidsId);
  } else if (qId) {
    const q = db.prepare('SELECT technical_data_id FROM quotations WHERE id = ?').get(qId);
    if (q && q.technical_data_id) {
      technical_data = db.prepare('SELECT * FROM technical_data WHERE id = ?').get(q.technical_data_id);
    }
  }
  if (!technical_data && o.lead_id) {
    technical_data = db.prepare('SELECT * FROM technical_data WHERE lead_id = ? ORDER BY id DESC LIMIT 1').get(o.lead_id);
  }

  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(o.lead_id);
  const customer = o.customer_id ? db.prepare('SELECT * FROM customers WHERE id = ?').get(o.customer_id) : null;
  const frozen = isFrozen(req.params.id);

  res.json({
    ...getApprovals(req.params.id),
    production_ready: frozen,
    technical_approval_status: o.technical_approval_status || (frozen ? 'approved' : 'pending'),
    order: {
      id: o.id,
      order_number: o.order_number,
      item: o.item,
      model_number: o.model_number,
      stage: o.stage,
      lead_id: o.lead_id,
      lead_name: lead ? lead.name : '',
      company: lead ? lead.company : '',
      customer_id: o.customer_id,
      customer_name: customer ? customer.name : (lead ? lead.company || lead.name : ''),
      quote_id: qId || null,
      quotation_id: qId || null,
      accepted_revision: o.accepted_revision ?? null,
      technical_data_id: o.technical_data_id || (technical_data ? technical_data.id : null),
      technical_approval_status: o.technical_approval_status || (frozen ? 'approved' : 'pending'),
      technical_approved_at: o.technical_approved_at || null,
      technical_approved_by_name: userName(o.technical_approved_by),
      customer_po_number: o.customer_po_number || null,
      customer_po_date: o.customer_po_date || null,
      customer_po_file: o.customer_po_file || null,
      payment_terms: o.payment_terms || null,
      agreed_delivery_date: o.agreed_delivery_date || null,
      dispatch_vehicle_number: o.dispatch_vehicle_number || null,
      dispatch_file: o.dispatch_file || null,
    },
    technical_data: technical_data || null,
  });
});

// Phase 4: Order Technical Handoff & Questionnaire API
router.get('/:id/technical-handoff', (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!o) return res.status(404).json({ error: 'Order not found' });
  if (!orderApprovalsVisible(o, req.user)) return res.status(403).json({ error: 'This order is outside your access scope' });

  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(o.lead_id);
  const qId = o.quote_id || o.quotation_id;
  const quote = qId ? db.prepare('SELECT * FROM quotations WHERE id = ?').get(qId) : null;

  let currentTechData = null;
  if (o.technical_data_id) {
    currentTechData = db.prepare('SELECT * FROM technical_data WHERE id = ?').get(o.technical_data_id);
  }
  if (!currentTechData && quote && quote.technical_data_id) {
    currentTechData = db.prepare('SELECT * FROM technical_data WHERE id = ?').get(quote.technical_data_id);
  }
  if (!currentTechData && o.lead_id) {
    currentTechData = db.prepare('SELECT * FROM technical_data WHERE lead_id = ? ORDER BY id DESC LIMIT 1').get(o.lead_id);
  }

  // Original sales quotation technical snapshot
  let salesSnapshot = null;
  if (quote && quote.technical_data_id) {
    salesSnapshot = db.prepare('SELECT * FROM technical_data WHERE id = ?').get(quote.technical_data_id);
  } else if (currentTechData) {
    salesSnapshot = currentTechData;
  }

  const missingFields = getTechnicalMissingFields(currentTechData);
  const isComplete = missingFields.length === 0;
  const status = isComplete ? 'Complete' : (missingFields.length < TECHNICAL_SPEC_FIELDS.length ? 'Partial' : 'Incomplete');

  const isOwner = lead && lead.owner_id === req.user.id;
  const isProdOrMgmt = req.user.tier === 'production' || req.user.role === 'admin' || MANAGEMENT_TIERS.includes(req.user.tier);
  const frozen = isFrozen(o.id);
  const canEdit = (isOwner || isProdOrMgmt) && !frozen;

  const qStage = db.prepare("SELECT * FROM order_approval_stages WHERE order_id = ? AND item = 'technical_questionnaire'").get(o.id);

  res.json({
    order_id: o.id,
    quote_id: qId || null,
    accepted_revision: o.accepted_revision ?? null,
    lead_id: o.lead_id,
    lead_name: lead ? lead.name : '',
    company: lead ? lead.company : '',
    item: o.item,
    amount: o.amount,
    customer_po_number: o.customer_po_number,
    customer_po_date: o.customer_po_date,
    payment_terms: o.payment_terms,
    agreed_delivery_date: o.agreed_delivery_date,
    technical_data_id: currentTechData ? currentTechData.id : null,
    technical_data: currentTechData || null,
    sales_technical_snapshot: salesSnapshot || null,
    sales_technical_summary: quote ? quote.technical_summary : null,
    missing_fields: missingFields,
    completed_fields_count: TECHNICAL_SPEC_FIELDS.length - missingFields.length,
    total_fields_count: TECHNICAL_SPEC_FIELDS.length,
    is_complete: isComplete,
    status,
    can_edit: canEdit,
    is_frozen: frozen,
    stage_1_status: qStage ? qStage.status : 'pending',
    stage_1_notes: qStage ? qStage.notes : null
  });
});

router.patch('/:id/technical-handoff', (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!o) return res.status(404).json({ error: 'Order not found' });
  if (!orderApprovalsVisible(o, req.user)) return res.status(403).json({ error: 'This order is outside your access scope' });

  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(o.lead_id);
  const isOwner = lead && lead.owner_id === req.user.id;
  const isProdOrMgmt = req.user.tier === 'production' || req.user.role === 'admin' || MANAGEMENT_TIERS.includes(req.user.tier);

  if (!isOwner && !isProdOrMgmt) {
    return res.status(403).json({ error: 'You are not authorized to update technical handoff for this order' });
  }

  if (isFrozen(o.id)) {
    return res.status(409).json({ error: 'Specifications locked. Order is frozen for production.' });
  }

  const {
    technical_input, pouch_type, filling_range, speed_ppm, sealing_type,
    electrical_spec, compressed_air, nitrogen_flushing, product_sample_details,
    plant_layout_note, requirement_form, notes, mark_questionnaire_completed
  } = req.body;

  const now = Date.now();
  const qId = o.quote_id || o.quotation_id;
  const quote = qId ? db.prepare('SELECT * FROM quotations WHERE id = ?').get(qId) : null;

  let currentTd = o.technical_data_id ? db.prepare('SELECT * FROM technical_data WHERE id = ?').get(o.technical_data_id) : null;
  let targetTdId = o.technical_data_id;

  // Copy-On-Write snapshot protection:
  // If this technical_data row is also referenced by the original quotation,
  // do NOT overwrite it! Clone into an order-specific technical_data row.
  const isQuoteSnapshot = quote && quote.technical_data_id && Number(quote.technical_data_id) === Number(targetTdId);

  if (!currentTd || isQuoteSnapshot) {
    const insertRes = db.prepare(`
      INSERT INTO technical_data (
        lead_id, requirement_form, technical_input, plant_layout_note, utility_requirement,
        product_sample_details, capacity_requirement, budget_timeline, application_study,
        status, pouch_type, filling_range, speed_ppm, sealing_type, electrical_spec,
        compressed_air, nitrogen_flushing, updated_at, updated_by, created_at
      ) VALUES (
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?
      )
    `).run(
      o.lead_id,
      requirement_form !== undefined ? requirement_form : (currentTd ? currentTd.requirement_form : o.item),
      technical_input !== undefined ? technical_input : (currentTd ? currentTd.technical_input : o.item),
      plant_layout_note !== undefined ? plant_layout_note : (currentTd ? currentTd.plant_layout_note : null),
      currentTd ? currentTd.utility_requirement : null,
      product_sample_details !== undefined ? product_sample_details : (currentTd ? currentTd.product_sample_details : null),
      currentTd ? currentTd.capacity_requirement : null,
      currentTd ? currentTd.budget_timeline : null,
      currentTd ? currentTd.application_study : null,
      'completed',
      pouch_type !== undefined ? pouch_type : (currentTd ? currentTd.pouch_type : null),
      filling_range !== undefined ? filling_range : (currentTd ? currentTd.filling_range : null),
      speed_ppm !== undefined ? speed_ppm : (currentTd ? currentTd.speed_ppm : null),
      sealing_type !== undefined ? sealing_type : (currentTd ? currentTd.sealing_type : null),
      electrical_spec !== undefined ? electrical_spec : (currentTd ? currentTd.electrical_spec : null),
      compressed_air !== undefined ? compressed_air : (currentTd ? currentTd.compressed_air : null),
      nitrogen_flushing !== undefined ? nitrogen_flushing : (currentTd ? currentTd.nitrogen_flushing : null),
      now,
      req.user.id,
      now
    );
    targetTdId = Number(insertRes.lastInsertRowid);
    db.prepare('UPDATE orders SET technical_data_id = ?, updated_at = ? WHERE id = ?').run(targetTdId, now, o.id);
  } else {
    db.prepare(`
      UPDATE technical_data SET
        technical_input = CASE WHEN ? IS NOT NULL THEN ? ELSE technical_input END,
        pouch_type = CASE WHEN ? IS NOT NULL THEN ? ELSE pouch_type END,
        filling_range = CASE WHEN ? IS NOT NULL THEN ? ELSE filling_range END,
        speed_ppm = CASE WHEN ? IS NOT NULL THEN ? ELSE speed_ppm END,
        sealing_type = CASE WHEN ? IS NOT NULL THEN ? ELSE sealing_type END,
        electrical_spec = CASE WHEN ? IS NOT NULL THEN ? ELSE electrical_spec END,
        compressed_air = CASE WHEN ? IS NOT NULL THEN ? ELSE compressed_air END,
        nitrogen_flushing = CASE WHEN ? IS NOT NULL THEN ? ELSE nitrogen_flushing END,
        product_sample_details = CASE WHEN ? IS NOT NULL THEN ? ELSE product_sample_details END,
        plant_layout_note = CASE WHEN ? IS NOT NULL THEN ? ELSE plant_layout_note END,
        requirement_form = CASE WHEN ? IS NOT NULL THEN ? ELSE requirement_form END,
        status = 'completed',
        updated_at = ?,
        updated_by = ?
      WHERE id = ?
    `).run(
      technical_input !== undefined ? technical_input : null, technical_input !== undefined ? technical_input : null,
      pouch_type !== undefined ? pouch_type : null, pouch_type !== undefined ? pouch_type : null,
      filling_range !== undefined ? filling_range : null, filling_range !== undefined ? filling_range : null,
      speed_ppm !== undefined ? speed_ppm : null, speed_ppm !== undefined ? speed_ppm : null,
      sealing_type !== undefined ? sealing_type : null, sealing_type !== undefined ? sealing_type : null,
      electrical_spec !== undefined ? electrical_spec : null, electrical_spec !== undefined ? electrical_spec : null,
      compressed_air !== undefined ? compressed_air : null, compressed_air !== undefined ? compressed_air : null,
      nitrogen_flushing !== undefined ? nitrogen_flushing : null, nitrogen_flushing !== undefined ? nitrogen_flushing : null,
      product_sample_details !== undefined ? product_sample_details : null, product_sample_details !== undefined ? product_sample_details : null,
      plant_layout_note !== undefined ? plant_layout_note : null, plant_layout_note !== undefined ? plant_layout_note : null,
      requirement_form !== undefined ? requirement_form : null, requirement_form !== undefined ? requirement_form : null,
      now,
      req.user.id,
      targetTdId
    );
  }

  const updatedTd = db.prepare('SELECT * FROM technical_data WHERE id = ?').get(targetTdId);
  const missing = getTechnicalMissingFields(updatedTd);
  const qStage = db.prepare("SELECT * FROM order_approval_stages WHERE order_id = ? AND item = 'technical_questionnaire'").get(o.id);
  const stageNotes = notes !== undefined ? notes : (qStage ? qStage.notes : `Technical handoff updated by ${req.user.name}`);

  let newStageStatus = qStage ? qStage.status : 'pending';
  if (mark_questionnaire_completed && isProdOrMgmt && missing.length === 0) {
    newStageStatus = 'approved';
  } else if (newStageStatus === 'pending') {
    newStageStatus = 'in_progress';
  }

  db.prepare(`
    INSERT INTO order_approval_stages
      (order_id, item, status, notes, submitted_by, submitted_at, approved_by, approved_at, updated_at)
    VALUES
      (?, 'technical_questionnaire', ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(order_id, item) DO UPDATE SET
      status = excluded.status,
      notes = excluded.notes,
      submitted_by = CASE WHEN excluded.status = 'submitted' THEN excluded.submitted_by ELSE order_approval_stages.submitted_by END,
      submitted_at = CASE WHEN excluded.status = 'submitted' THEN excluded.submitted_at ELSE order_approval_stages.submitted_at END,
      approved_by = CASE WHEN excluded.status = 'approved' THEN excluded.approved_by ELSE order_approval_stages.approved_by END,
      approved_at = CASE WHEN excluded.status = 'approved' THEN excluded.approved_at ELSE order_approval_stages.approved_at END,
      updated_at = excluded.updated_at
  `).run(
    o.id,
    newStageStatus,
    stageNotes,
    newStageStatus === 'submitted' ? req.user.id : null,
    newStageStatus === 'submitted' ? now : null,
    newStageStatus === 'approved' ? req.user.id : null,
    newStageStatus === 'approved' ? now : null,
    now
  );

  if (o.technical_approval_status === 'pending') {
    db.prepare("UPDATE orders SET technical_approval_status = 'in_progress', updated_at = ? WHERE id = ?").run(now, o.id);
  }

  audit(req.user.id, 'order_technical_handoff_updated', 'order', o.id, {
    order_id: o.id,
    technical_data_id: targetTdId,
    missing_fields_count: missing.length,
    stage_1_status: newStageStatus
  });

  res.json({
    success: true,
    order_id: o.id,
    technical_data_id: targetTdId,
    technical_data: updatedTd,
    missing_fields: missing,
    is_complete: missing.length === 0,
    status: missing.length === 0 ? 'Complete' : (missing.length < TECHNICAL_SPEC_FIELDS.length ? 'Partial' : 'Incomplete'),
    stage_1_status: newStageStatus
  });
});

router.patch('/:id/approvals/:item',
  requireTier(...APPROVAL_TIERS),
  requireModulePermission('production_qc', ['E', 'A']),
  (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!o) return res.status(404).json({ error: 'Order not found' });
  if (!orderApprovalsVisible(o, req.user)) return res.status(403).json({ error: 'This order is outside your access scope' });
  const { item } = req.params;
  if (!APPROVAL_ITEMS.includes(item)) return res.status(400).json({ error: 'Unknown approval item: ' + item });
  if (item !== 'engineering_freeze' && isFrozen(o.id)) {
    return res.status(409).json({ error: 'This order is engineering-frozen — use POST /:id/approvals/reopen first' });
  }

  const { status, notes, rejection_reason } = req.body;
  if (!APPROVAL_STATUSES.includes(status)) return res.status(400).json({ error: 'status must be one of: ' + APPROVAL_STATUSES.join(', ') });
  if (status === 'rejected' && !rejection_reason) return res.status(400).json({ error: 'rejection_reason is required when rejecting a stage' });

  if (item === 'engineering_freeze' && status === 'approved') {
    const pending = pendingApprovalItems(o.id).filter((i) => i !== 'engineering_freeze');
    if (pending.length) {
      return res.status(409).json({ error: 'Cannot freeze — mandatory approval stages are still incomplete', pending_approvals: pending });
    }
  }

  const existing = db.prepare('SELECT * FROM order_approval_stages WHERE order_id = ? AND item = ?').get(o.id, item);
  const previousStatus = existing ? existing.status : 'pending';
  const now = Date.now();
  const row = {
    order_id: o.id, item, status,
    notes: notes !== undefined ? notes : (existing ? existing.notes : null),
    rejection_reason: status === 'rejected' ? rejection_reason : null,
    submitted_by: status === 'submitted' ? req.user.id : (existing ? existing.submitted_by : null),
    submitted_at: status === 'submitted' ? now : (existing ? existing.submitted_at : null),
    approved_by: status === 'approved' ? req.user.id : (existing ? existing.approved_by : null),
    approved_at: status === 'approved' ? now : (existing ? existing.approved_at : null),
    rejected_by: status === 'rejected' ? req.user.id : (existing ? existing.rejected_by : null),
    rejected_at: status === 'rejected' ? now : (existing ? existing.rejected_at : null),
    updated_at: now,
  };
  db.prepare(`INSERT INTO order_approval_stages
      (order_id, item, status, notes, rejection_reason, submitted_by, submitted_at, approved_by, approved_at, rejected_by, rejected_at, updated_at)
      VALUES (@order_id,@item,@status,@notes,@rejection_reason,@submitted_by,@submitted_at,@approved_by,@approved_at,@rejected_by,@rejected_at,@updated_at)
    ON CONFLICT(order_id, item) DO UPDATE SET
      status=excluded.status, notes=excluded.notes, rejection_reason=excluded.rejection_reason,
      submitted_by=excluded.submitted_by, submitted_at=excluded.submitted_at,
      approved_by=excluded.approved_by, approved_at=excluded.approved_at,
      rejected_by=excluded.rejected_by, rejected_at=excluded.rejected_at, updated_at=excluded.updated_at`).run(row);

  // Update order technical_approval_status accordingly
  if (item === 'engineering_freeze' && status === 'approved') {
    db.prepare("UPDATE orders SET technical_approval_status = 'approved', technical_approved_at = ?, technical_approved_by = ?, updated_at = ? WHERE id = ?")
      .run(now, req.user.id, now, o.id);
  } else if (status === 'rejected') {
    db.prepare("UPDATE orders SET technical_approval_status = 'rejected', updated_at = ? WHERE id = ?")
      .run(now, o.id);
  } else if ((status === 'in_progress' || status === 'submitted' || status === 'approved') && (!o.technical_approval_status || o.technical_approval_status === 'pending')) {
    db.prepare("UPDATE orders SET technical_approval_status = 'in_progress', updated_at = ? WHERE id = ?")
      .run(now, o.id);
  }

  // Only a genuine status transition is audited/notified — saving notes again (or re-sending
  // the same status with no change) updates the row silently rather than spamming history/inbox.
  if (status !== previousStatus) {
    audit(req.user.id, 'order_approval_status_change', 'order_approval', `${o.id}:${item}`, {
      previous_status: previousStatus, new_status: status, rejection_reason: status === 'rejected' ? rejection_reason : undefined,
    });
    notifyOrderApprovalEvent(o, item, status, req.user.id, now);
  }

  res.json({ ...getApprovals(o.id), production_ready: isFrozen(o.id) });
});

// Explicit controlled re-open, required after a freeze instead of silently editing a
// frozen stage — management tiers only (not the day-to-day `production` tier).
router.post('/:id/approvals/reopen',
  requireTier(...MANAGEMENT_TIERS),
  // Super Admin audit S3 (doc 6.1): reopening approved specifications is a technical-data approval.
  // Was production_qc 'E', which no management tier holds, so only the Super Admin could reopen.
  requireModulePermission('technical_data', 'A'),
  (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!o) return res.status(404).json({ error: 'Order not found' });
  if (!orderApprovalsVisible(o, req.user)) return res.status(403).json({ error: 'This order is outside your access scope' });
  if (!isFrozen(o.id)) return res.status(409).json({ error: 'This order is not frozen' });
  const { reason } = req.body;
  if (!reason) return res.status(400).json({ error: 'A reason is required to reopen a frozen order' });

  const now = Date.now();
  db.prepare(`UPDATE order_approval_stages SET status='in_progress', approved_by=NULL, approved_at=NULL, updated_at=? WHERE order_id=? AND item='engineering_freeze'`)
    .run(now, o.id);
  db.prepare(`UPDATE orders SET technical_approval_status = 'in_progress', technical_approved_at = NULL, technical_approved_by = NULL, updated_at = ? WHERE id = ?`)
    .run(now, o.id);
  audit(req.user.id, 'order_approval_reopened', 'order_approval', `${o.id}:engineering_freeze`, { reason });
  notifyOrderApprovalEvent(o, 'engineering_freeze', 'in_progress', req.user.id, now);
  res.json({ ...getApprovals(o.id), production_ready: isFrozen(o.id) });
});

// -- Documents (optional/supplementary — never required for approval) --
router.get('/:id/approvals/:item/files', (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!o) return res.status(404).json({ error: 'Order not found' });
  if (!orderApprovalsVisible(o, req.user)) return res.status(403).json({ error: 'This order is outside your access scope' });
  const rows = db.prepare('SELECT * FROM order_approval_files WHERE order_id = ? AND item = ? ORDER BY created_at DESC')
    .all(req.params.id, req.params.item);
  res.json(rows);
});

router.post('/:id/approvals/:item/files',
  requireTier(...APPROVAL_TIERS),
  requireModulePermission('production_qc', ['E', 'A']),
  (req, res) => {
  upload.single('file')(req, res, (err) => {
    if (err) {
      return res.status(400).json({ error: err.message || 'File upload error' });
    }
    const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
    if (!o) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(404).json({ error: 'Order not found' });
    }
    if (!orderApprovalsVisible(o, req.user)) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(403).json({ error: 'This order is outside your access scope' });
    }
    if (!APPROVAL_ITEMS.includes(req.params.item)) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(400).json({ error: 'Unknown approval item: ' + req.params.item });
    }
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

    const row = {
      order_id: req.params.id, item: req.params.item, original_name: req.file.originalname,
      file_path: req.file.filename, uploaded_by: req.user.id, created_at: Date.now(),
    };
    const info = db.prepare(`INSERT INTO order_approval_files (order_id, item, original_name, file_path, uploaded_by, created_at)
      VALUES (@order_id,@item,@original_name,@file_path,@uploaded_by,@created_at)`).run(row);
    res.status(201).json({ ...row, id: info.lastInsertRowid, uploader_name: req.user.name });
  });
});

router.get('/:id/approvals/:item/files/:fileId/download', (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!o || !orderApprovalsVisible(o, req.user)) return res.status(404).end();
  const row = db.prepare('SELECT * FROM order_approval_files WHERE id = ? AND order_id = ? AND item = ?')
    .get(req.params.fileId, req.params.id, req.params.item);
  if (!row) return res.status(404).end();
  res.download(uploadPaths.readPath('order-approvals', row.order_id, row.item, row.file_path), row.original_name);
});

router.delete('/:id/approvals/:item/files/:fileId',
  requireTier(...APPROVAL_TIERS),
  requireModulePermission('production_qc', ['E', 'A']),
  (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!o || !orderApprovalsVisible(o, req.user)) return res.status(404).end();
  const row = db.prepare('SELECT * FROM order_approval_files WHERE id = ? AND order_id = ? AND item = ?')
    .get(req.params.fileId, req.params.id, req.params.item);
  if (!row) return res.status(404).end();
  fs.unlink(uploadPaths.readPath('order-approvals', row.order_id, row.item, row.file_path), () => {});
  db.prepare('DELETE FROM order_approval_files WHERE id = ?').run(row.id);
  res.json({ ok: true });
});

module.exports = router;
module.exports.APPROVAL_ITEMS = APPROVAL_ITEMS;
module.exports.APPROVAL_TIERS = APPROVAL_TIERS;
module.exports.getApprovals = getApprovals;
module.exports.pendingApprovalItems = pendingApprovalItems;
module.exports.isFrozen = isFrozen;
module.exports.visibleOrder = visibleOrder;
