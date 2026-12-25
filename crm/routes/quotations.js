const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { requestFeedback } = require('./feedback');
const { awardPoints, getPointValue } = require('./rewards');
const { sendEmail, sendWhatsApp } = require('../services/notify');
const { visibleLeadsFilter, MANAGEMENT_TIERS } = require('./leads');
const { notifyQuotationEvent, notifyQuotationApprovalRequest, notifyOrderReceived } = require('./notifications');
const { audit } = require('./audit-log');
const { recordLeadActivity } = require('../services/lead-activity');
const { generateQuotationPdf } = require('../services/pdf-generator');
const { ensureQuotationToken, logOutboundMessage } = require('../services/client-reminders');
const { requiresSuperAdminApprovalReason } = require('../services/quotation-approval-policy');

const router = express.Router();
router.use(requireAuth);
router.use((req, res, next) => require('../services/inside-sales-policy').blockInsideSalesQuotationWrites(req, res, next));

const uploadPaths = require('../config/uploads');
const UPLOAD_ROOT = uploadPaths.uploadPath('quotations');
const PO_UPLOAD_ROOT = process.env.NODE_ENV === 'test' && process.env.TEST_TEMP_ROOT && !process.env.UPLOAD_DIR
  ? path.join(process.env.TEST_TEMP_ROOT, 'uploads', 'orders', 'po')
  : uploadPaths.uploadPath('orders', 'po');
const ALLOWED_PO_EXTS = ['.pdf', '.png', '.jpg', '.jpeg', '.doc', '.docx'];
const ALLOWED_LOSS_REASONS = [
  'price_too_high',
  'lost_to_competitor',
  'lead_time_too_long',
  'spec_mismatch',
  'budget_cancelled',
  'other',
];
const SEND_CHANNELS = ['WhatsApp', 'Email'];

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = path.join(UPLOAD_ROOT, req.params.id);
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => {
      cb(null, `${Date.now()}-${file.originalname.replace(/[^a-zA-Z0-9.\-_]/g, '_')}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
});

const poUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      fs.mkdirSync(PO_UPLOAD_ROOT, { recursive: true });
      cb(null, PO_UPLOAD_ROOT);
    },
    filename: (req, file, cb) => {
      cb(null, `${Date.now()}-${file.originalname.replace(/[^a-zA-Z0-9.\-_]/g, '_')}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_PO_EXTS.includes(ext)) {
      return cb(new Error('Invalid PO file type. Allowed: PDF, PNG, JPG, Word (doc/docx)'));
    }
    cb(null, true);
  },
});

function nextQId() {
  return db.nextSequentialId('quotations', 'QT-');
}
function nextOId() {
  return db.nextSequentialId('orders', 'ORD-');
}

const {
  canViewConfidentialMargins,
  checkModulePermission,
  requireModulePermission,
  requireControlCentreContext,
  getEffectiveDiscountPolicy,
  resolveRequiredApproverTier,
  calculateQuotationCommercials,
} = require('../services/rbac-discount-engine');
router.use(requireControlCentreContext({
  quotations: 'sales.quotations',
  discount_approvals: 'sales.quotation_approval',
  technical_data: 'sales.technical',
}));

// Visibility gated the same way as GET /api/leads and GET /api/orders: a quotation is visible
// if the user has 'V' permission on the 'quotations' module AND its lead is within their scope.
function quotationVisible(lead, user) {
  if (!lead || !user) return false;
  if (!checkModulePermission(user, 'quotations', 'V')) return false;
  if ((user.role === 'admin' || user.tier === 'super_admin' || user.tier === 'sales_head' || user.tier === 'sales_director') && !user.dealer_id && user.tier !== 'dealer') {
    return true;
  }
  return visibleLeadsFilter([lead], user).length > 0;
}

// priceListIds[i] = product_price_list id for line i, resolved by the server from a product code the
// request supplied (FT-2 standard-deal check); omitted -> NULL. Pricing itself is unchanged.
function saveQuotationItems(quotationId, itemsArray, priceListIds = []) {
  if (!quotationId) return;
  require('../services/standard-deal').ensureColumns();
  db.prepare('DELETE FROM quotation_items WHERE quotation_id = ?').run(quotationId);
  if (!Array.isArray(itemsArray) || itemsArray.length === 0) return;
  const ins = db.prepare(`
    INSERT INTO quotation_items (
      quotation_id, line_number, product_code, machine_id, item_name, description,
      product_category, quantity, unit_price, gross_amount,
      discount_pct, discount_amount, net_amount,
      gst_pct, gst_amount, total_amount,
      unit_cost, margin_pct, created_at, price_list_item_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const now = Date.now();
  itemsArray.forEach((it, idx) => {
    ins.run(
      quotationId,
      it.line_number || (idx + 1),
      it.product_code || null,
      it.machine_id || null,
      it.item_name || it.item || 'Industrial Packaging Machinery',
      it.description || null,
      it.product_category || null,
      it.quantity || 1,
      it.unit_price || 0,
      it.gross_amount || 0,
      it.discount_pct || 0,
      it.discount_amount || 0,
      it.net_amount || 0,
      it.gst_pct ?? 18,
      it.gst_amount || 0,
      it.total_amount || 0,
      it.unit_cost !== undefined ? it.unit_cost : null,
      it.margin_pct !== undefined ? it.margin_pct : null,
      now,
      priceListIds[idx] !== undefined ? priceListIds[idx] : null
    );
  });
}

// Price-list ids for lines from what the REQUEST supplied: each line's own product_code, or the
// single-line product_code. A name-only line (even one that matches a price-list name) gets none.
function requestedPriceListIds(rawItems, singleProductCode) {
  const { priceListItemIdForCode } = require('../services/standard-deal');
  if (Array.isArray(rawItems) && rawItems.length) return rawItems.map((l) => priceListItemIdForCode(l && (l.product_code || l.code)));
  return [priceListItemIdForCode(singleProductCode)];
}
/** Carries each existing line's price_list_item_id forward when lines are re-priced in place. */
function existingPriceListIds(quotationId) {
  require('../services/standard-deal').ensureColumns();
  return db.prepare('SELECT price_list_item_id FROM quotation_items WHERE quotation_id = ? ORDER BY line_number ASC, id ASC').all(quotationId).map((r) => r.price_list_item_id);
}

// Standard-deal inputs (FT-2): declared standard specification and the approved payment-terms
// template. Only the quote owner (the lead's owner) may set them; every change is audited.
function applyStandardTerms(q, lead, input, user) {
  const sd = require('../services/standard-deal');
  sd.ensureColumns();
  const wantsSpec = input.declared_standard_spec !== undefined;
  const wantsTemplate = input.payment_terms_template_id !== undefined;
  if (!wantsSpec && !wantsTemplate) return null;
  if (!lead || lead.owner_id !== user.id) return { status: 403, error: 'Only the quotation owner can set the standard specification and payment terms' };
  const cur = db.prepare('SELECT declared_standard_spec, payment_terms_template_id FROM quotations WHERE id = ?').get(q.id);
  let templateId = cur.payment_terms_template_id;
  if (wantsTemplate) {
    const v = input.payment_terms_template_id;
    if (v === null || v === '') templateId = null;
    else if (!require('../services/payment-terms-templates').getTemplate(v)) return { status: 400, error: 'Choose an approved payment-terms template' };
    else templateId = String(v);
  }
  const spec = wantsSpec ? (input.declared_standard_spec === true || input.declared_standard_spec === 1 || input.declared_standard_spec === '1' || input.declared_standard_spec === 'true' ? 1 : 0) : cur.declared_standard_spec;
  if (spec === cur.declared_standard_spec && templateId === cur.payment_terms_template_id) return null;
  db.prepare('UPDATE quotations SET declared_standard_spec = ?, payment_terms_template_id = ?, updated_at = ? WHERE id = ?').run(spec, templateId, Date.now(), q.id);
  audit(user.id, 'quotation_standard_terms_set', 'quotation', q.id, {
    before: { declared_standard_spec: cur.declared_standard_spec, payment_terms_template_id: cur.payment_terms_template_id },
    after: { declared_standard_spec: spec, payment_terms_template_id: templateId },
  });
  return null;
}

function getQuotationItems(quotationId, user, fallbackQuote = null) {
  if (!quotationId) return [];
  let rows = db.prepare('SELECT * FROM quotation_items WHERE quotation_id = ? ORDER BY line_number ASC, id ASC').all(quotationId);
  if (rows.length === 0 && fallbackQuote && fallbackQuote.item) {
    const qty = Math.max(1, Number(fallbackQuote.quantity) || 1);
    const gross = Number(fallbackQuote.gross_amount) || Number(fallbackQuote.base_selling_price) || parseFloat(String(fallbackQuote.amount || '0').replace(/[^0-9.]/g, '')) || 0;
    const unitPrice = Number(fallbackQuote.base_selling_price) || Math.round((gross / qty) * 100) / 100;
    const discPct = Number(fallbackQuote.discount_pct) || 0;
    const discAmt = Number(fallbackQuote.discount_amount) || Math.round(gross * (discPct / 100) * 100) / 100;
    const netAmt = Number(fallbackQuote.net_amount) || Math.round((gross - discAmt) * 100) / 100;
    const gstPct = fallbackQuote.gst_pct !== undefined && fallbackQuote.gst_pct !== null ? Number(fallbackQuote.gst_pct) : 18;
    const gstAmt = Number(fallbackQuote.gst_amount) || Math.round(netAmt * (gstPct / 100) * 100) / 100;
    const totalAmt = Number(fallbackQuote.total_amount) || Math.round((netAmt + gstAmt) * 100) / 100;
    rows = [{
      id: null,
      quotation_id: quotationId,
      line_number: 1,
      product_code: fallbackQuote.product_code || null,
      machine_id: null,
      item_name: fallbackQuote.item,
      description: fallbackQuote.technical_summary || null,
      product_category: fallbackQuote.product_category || null,
      quantity: qty,
      unit_price: unitPrice,
      gross_amount: gross,
      discount_pct: discPct,
      discount_amount: discAmt,
      net_amount: netAmt,
      gst_pct: gstPct,
      gst_amount: gstAmt,
      total_amount: totalAmt,
      unit_cost: fallbackQuote.unit_cost !== undefined ? fallbackQuote.unit_cost : null,
      margin_pct: fallbackQuote.margin_pct !== undefined ? fallbackQuote.margin_pct : null,
    }];
  }
  const canViewMargin = user ? canViewConfidentialMargins(user) : false;
  return rows.map((r) => {
    if (canViewMargin) return r;
    const copy = { ...r };
    delete copy.unit_cost;
    delete copy.margin_pct;
    return copy;
  });
}

function sanitizeQuotationForUser(q, user) {
  if (!q) return q;
  const copy = { ...q };
  if (copy.approval_status === 'pending' && copy.effective_approver_tier === undefined) {
    copy.effective_approver_tier = effectiveApproverTier(copy, db.prepare('SELECT * FROM leads WHERE id = ?').get(copy.lead_id));
  }
  // Who approved it (10 Nov 2026): the Sales Engineer's panel says "Approved by the Super Admin" with the note.
  if (copy.approval_status === 'approved' && copy.approved_by && copy.approved_by_tier === undefined) {
    try {
      const u = db.prepare('SELECT tier, role FROM users WHERE id = ?').get(copy.approved_by);
      copy.approved_by_tier = u ? ((u.role === 'admin' || u.tier === 'super_admin') ? 'super_admin' : (u.tier || null)) : null;
    } catch (_) { copy.approved_by_tier = null; }
  }
  copy.items = getQuotationItems(q.id, user, q);
  if (Array.isArray(copy.revisions)) {
    copy.revisions = copy.revisions.map((revision) => sanitizeRevisionForUser(revision, user));
  }
  if (canViewConfidentialMargins(user)) return copy;
  delete copy.unit_cost;
  delete copy.margin_pct;
  return copy;
}

function sanitizeRevisionForUser(revision, user) {
  const copy = { ...revision };
  let items = [];
  try {
    const parsed = JSON.parse(revision.items_snapshot_json || '[]');
    if (Array.isArray(parsed)) items = parsed;
  } catch (_) {
    // A malformed/legacy snapshot is not exposed as raw JSON.
  }
  if (!canViewConfidentialMargins(user)) {
    items = items.map((item) => {
      const safeItem = { ...item };
      delete safeItem.unit_cost;
      delete safeItem.margin_pct;
      return safeItem;
    });
  }
  copy.items = items;
  delete copy.items_snapshot_json;
  return copy;
}

// Archives the quotation's CURRENT version into quotation_revisions (immutable snapshot) before
// its commercials change. Shared by the revise flow (PUT /:id) and "approve a lower discount", so
// both supersede a version the same way. `previousItems` = that version's quotation_items rows.
function archiveQuotationVersion(q, { reason, previousItems, actorId, now }) {
  const prevVersion = Number(q.version_number) || 1;
  db.prepare(`
    INSERT INTO quotation_revisions (
      quotation_id, version_number, item, quantity, base_selling_price, gross_amount,
      discount_pct, discount_amount, net_amount, gst_pct, gst_amount, total_amount,
      approval_status, approved_by, change_reason, revision_reason, items_snapshot_json, created_by, created_at,
      valid_till, version_issued_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    q.id, prevVersion, q.item, q.quantity || 1, q.base_selling_price || 0, q.gross_amount || 0,
    q.discount_pct || 0, q.discount_amount || 0, q.net_amount || 0, q.gst_pct ?? 18, q.gst_amount || 0, q.total_amount || 0,
    q.approval_status, q.approved_by, reason, reason, JSON.stringify(previousItems || []), actorId, now,
    // The archived version's own validity, and when it was issued: version 1 at quote creation,
    // version N when it replaced version N-1 (that snapshot's archive time).
    q.valid_till || null,
    prevVersion <= 1
      ? (q.created_at || null)
      : ((db.prepare('SELECT created_at FROM quotation_revisions WHERE quotation_id = ? AND version_number = ? ORDER BY id ASC LIMIT 1').get(q.id, prevVersion - 1) || {}).created_at || null)
  );
  return prevVersion + 1;
}

// D4 B2: expected-price negotiation. The customer's expected price is the quotation total BEFORE
// GST, compared with the price-list value of the same lines (gross_amount, no discount). It becomes
// a header discount % = (list - expected) / list, rounded to 2 decimals like the engine's own
// effective discount %. Returns { skip } when no expected price was sent, { error } on bad input, or
// { discount_pct, reason, expected_price, list_amount }. `dryRun(itemsWithoutLineDiscounts)` must
// run calculateQuotationCommercials with the request's own arguments and discount 0.
let expectedPriceColumnsReady = false;
function ensureExpectedPriceColumns() {
  if (expectedPriceColumnsReady) return;
  const cols = db.prepare('PRAGMA table_info(quotations)').all().map((c) => c.name);
  if (!cols.includes('expected_price')) db.exec('ALTER TABLE quotations ADD COLUMN expected_price REAL');
  if (!cols.includes('expected_price_reason')) db.exec('ALTER TABLE quotations ADD COLUMN expected_price_reason TEXT');
  // 28 Nov 2026 (price requests): what the salesman asked per machine and what the Super Admin decided (JSON).
  if (!cols.includes('price_decision')) db.exec('ALTER TABLE quotations ADD COLUMN price_decision TEXT');
  // 28 Nov 2026: the salesman sent the quotation to the Super Admin for approval at the list price.
  if (!cols.includes('review_requested')) db.exec('ALTER TABLE quotations ADD COLUMN review_requested INTEGER DEFAULT 0');
  // Customer acceptance evidence stays on the quotation revision it refers to; additive for existing databases.
  if (!cols.includes('acceptance_contact')) db.exec('ALTER TABLE quotations ADD COLUMN acceptance_contact TEXT');
  if (!cols.includes('acceptance_remarks')) db.exec('ALTER TABLE quotations ADD COLUMN acceptance_remarks TEXT');
  expectedPriceColumnsReady = true;
}
function resolveExpectedPrice(body, rawItems, dryRun) {
  if (body.expected_price === undefined || body.expected_price === null || body.expected_price === '') return { skip: true };
  const text = String(body.expected_price).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return { error: 'expected_price must be a positive amount in rupees (up to 2 decimals)' };
  const expected = Number(text);
  if (!(expected > 0)) return { error: 'expected_price must be greater than zero' };
  if (body.discount_pct !== undefined && body.discount_pct !== null && String(body.discount_pct).trim() !== '' && Number(body.discount_pct) !== 0) {
    return { error: 'Send either expected_price or discount_pct, not both' };
  }
  if (Array.isArray(rawItems) && rawItems.some((l) => l && l.discount_pct !== undefined && l.discount_pct !== null && String(l.discount_pct).trim() !== '' && Number(l.discount_pct) !== 0)) {
    return { error: 'expected_price applies to the whole quotation; remove line-level discounts' };
  }
  const reason = body.expected_price_reason !== undefined ? body.expected_price_reason : body.discount_reason;
  const list = dryRun(Array.isArray(rawItems) ? rawItems.map((l) => ({ ...l, discount_pct: 0 })) : rawItems).gross_amount;
  if (!(list > 0)) return { error: 'The price-list value of this quotation could not be determined' };
  if (expected > list + 0.001) return { error: `expected_price (${expected}) cannot be above the price-list value (${list})` };
  const pct = +(((list - expected) / list) * 100).toFixed(2);
  return { discount_pct: pct, reason: reason ? String(reason).trim().slice(0, 500) : null, expected_price: expected, list_amount: list };
}

function getEffectiveApproverAuthorityPct(user, context) {
  const ownPolicy = getEffectiveDiscountPolicy(user, context);
  let maxPct = Number(ownPolicy.max_discount_pct) || 0;
  let delegatedFrom = null;

  // Check if any active manager has delegated authority to this user right now (Section 5.3)
  const now = Date.now();
  const delegators = db.prepare(`
    SELECT * FROM users
    WHERE delegated_to_user_id = ? AND is_active = 1
      AND (delegation_start_at IS NULL OR delegation_start_at <= ?)
      AND (delegation_end_at IS NULL OR delegation_end_at >= ?)
  `).all(user.id, now, now);

  for (const d of delegators) {
    const delPolicy = getEffectiveDiscountPolicy(d, context);
    if ((Number(delPolicy.max_discount_pct) || 0) > maxPct) {
      maxPct = Number(delPolicy.max_discount_pct);
      delegatedFrom = d;
    }
  }
  return { max_discount_pct: maxPct, own_policy: ownPolicy, delegated_from: delegatedFrom };
}

// 22 Dec 2026 (performance): the quotation list read, narrowed to quotations of enquiries in the user's area. The
// visible-enquiry filter below it still decides every row, exactly as before; this only stops reading the whole company.
const QUOTE_LIST_SQL = `
    SELECT q.*, l.name as lead_name, l.company, l.product as lead_product, l.state as lead_state, l.branch as lead_branch,
      (SELECT MAX(s.created_at) FROM quotation_sends s WHERE s.quotation_id = q.id AND s.delivery_status IN ('sent', 'shared_manually')) as last_sent_at
    FROM quotations q
    LEFT JOIN leads l ON l.id = q.lead_id`;
function readQuotationRows(user) {
  const { leadScopeSql, readVisibleLeads } = require('./leads');
  const n = leadScopeSql(user);
  const rows = n ? db.prepare(`${QUOTE_LIST_SQL}\n    WHERE q.lead_id IN (SELECT id FROM leads WHERE ${n.where})\n    ORDER BY q.created_at DESC, q.rowid`).all(...n.params)
    : db.prepare(`${QUOTE_LIST_SQL}\n    ORDER BY q.created_at DESC, q.rowid`).all(); // same-time quotations in a fixed order (it was left to chance)
  const visibleLeads = readVisibleLeads(user, 'rowid');
  return { rows, visibleLeads };
}

// Previously unscoped — any authenticated user (including a Service Engineer, who must never
// see sales pricing) could fetch every quotation company-wide.
router.get('/', (req, res) => {
  if (!checkModulePermission(req.user, 'quotations', 'V')) {
    return res.status(403).json({ error: 'Your role tier is not permitted to perform this action' });
  }
  const { rows: listRows, visibleLeads } = readQuotationRows(req.user); let rows = listRows;
  const visibleLeadIds = new Set(visibleLeads.map((l) => l.id));
  const leadById = new Map(visibleLeads.map((l) => [l.id, l]));
  const { isStandardDeal } = require('../services/standard-deal');
  rows = rows.filter((q) => visibleLeadIds.has(q.lead_id)).map((q) => ({ ...sanitizeQuotationForUser({ ...q, effective_approver_tier: effectiveApproverTier(q, leadById.get(q.lead_id)) }, req.user), standard_deal: isStandardDeal(q) }));
  res.json(rows);
});

/**
 * Who will actually decide a pending quotation (two-panel model, 2 Nov 2026): the policy's approver role when an active
 * person in that role covers the customer, otherwise the Super Admin (services/approval-sla.js approversFor, the same
 * rule the approval notifications use). The screens show this, so a Sales Engineer is never told "with State Head" when
 * there is none.
 */
function effectiveApproverTier(q, lead) {
  if (!q || q.approval_status !== 'pending') return null;
  // Salesman discount rule (1 Dec 2026): the State Head decides, while one covers the customer.
  if (q.approval_rule === 'state_head') return lead && require('../services/salesman-discount-rule').stateHeadsFor(lead).length ? 'state_head' : 'super_admin';
  // Branch Head limit (3 Dec 2026): the Branch Head of the customer's branch, else the State Head, else the Super Admin.
  if (q.approval_rule === 'branch_head') { const sdr2 = require('../services/salesman-discount-rule'); return lead && sdr2.branchHeadsFor(lead, q.created_by).length ? 'branch_head' : (lead && sdr2.stateHeadsFor(lead).length ? 'state_head' : 'super_admin'); }
  // Company approval policy (10 Nov 2026): every pending request is the Super Admin's, whatever tier it was routed to.
  if (require('../services/approval-policy').centralMode()) return 'super_admin';
  const tier = q.current_approver_tier || q.required_approver_tier;
  if (!tier || tier === 'super_admin' || !lead) return tier || null;
  try {
    const ids = require('../services/approval-sla').approversFor(tier, lead);
    const covered = ids.length && db.prepare(`SELECT COUNT(*) n FROM users WHERE id IN (${ids.map(() => '?').join(',')}) AND tier = ?`).get(...ids, tier).n > 0;
    return covered ? tier : 'super_admin';
  } catch (_) { return tier; }
}

/** D-C: true when any price-list line's list price gives a margin below that item's minimum margin. */
function listPriceBelowMarginFloor(quotationId) {
  const rows = db.prepare(`SELECT p.base_selling_price, p.purchase_cost, p.min_margin_pct
    FROM quotation_items qi JOIN product_price_list p ON p.id = qi.price_list_item_id WHERE qi.quotation_id = ?`).all(quotationId);
  return rows.some((r) => Number(r.base_selling_price) > 0 && r.purchase_cost != null && r.min_margin_pct != null
    && ((Number(r.base_selling_price) - Number(r.purchase_cost)) / Number(r.base_selling_price)) * 100 < Number(r.min_margin_pct));
}

// GET /api/quotations/:id - single quotation detail with visibility check & inherited technical specifications
// ---- Customer POs (1 Dec 2026, owner: "after the final quotation is accepted by both the company and the client, the
// client sends the final purchase order on WhatsApp: both must be recorded, updated and saved in a new panel").
// GET  /api/quotations/customer-pos            final quotations (approved by us + accepted by the client) waiting
//                                               for the PO, and the POs received, with the check PO amount = quotation
// POST /api/quotations/:id/customer-po         record / replace the PO (multipart: po_file, po_number, po_date,
//                                               po_amount, channel, payment_terms, delivery_date, note). The first PO
//                                               confirms the order (the same conversion as "Confirm order"); every PO
//                                               version is kept in customer_po_history with its file.
// GET  /api/quotations/customer-po-file/:hid   a stored PO version's file
const PO_CHANNELS = ['WhatsApp', 'E-mail', 'By hand', 'Courier'];
let customerPoReady = false;
function ensureCustomerPo() {
  if (customerPoReady) return;
  const cols = db.prepare('PRAGMA table_info(orders)').all().map((c) => c.name);
  [['customer_po_amount', 'REAL'], ['customer_po_channel', 'TEXT'], ['customer_po_received_at', 'INTEGER'], ['customer_po_recorded_by', 'INTEGER'], ['customer_po_note', 'TEXT']]
    .forEach(([c, t]) => { if (!cols.includes(c)) db.exec(`ALTER TABLE orders ADD COLUMN ${c} ${t}`); });
  db.exec(`CREATE TABLE IF NOT EXISTS customer_po_history (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id TEXT NOT NULL, quotation_id TEXT, po_number TEXT, po_date INTEGER,
    po_amount REAL, channel TEXT, file TEXT, note TEXT, recorded_by INTEGER, created_at INTEGER NOT NULL)`);
  customerPoReady = true;
}
const poMatch = (amount, q) => {
  const a = Number(amount) || 0; if (!(a > 0)) return null;
  const total = Number(q.total_amount) || 0; const net = Number(q.net_amount) || 0;
  if (Math.abs(a - total) <= 1) return { ok: true, basis: 'incl. GST' };
  if (net && Math.abs(a - net) <= 1) return { ok: true, basis: 'before GST' };
  return { ok: false, diff: Math.round(a - total) };
};
// Latest proforma invoice of a quotation (services/proforma-invoice.js), for the Customer POs document sequence.
function proformaFor(quotationId) {
  try {
    require('../services/proforma-invoice');
    const pi = db.prepare("SELECT * FROM proforma_invoices WHERE quotation_id = ? ORDER BY CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END, created_at DESC LIMIT 1").get(quotationId);
    if (!pi) return null;
    const nm = (id) => (id ? (db.prepare('SELECT name, tier FROM users WHERE id = ?').get(id) || {}) : {});
    const by = nm(pi.created_by); const sentBy = nm(pi.sent_by);
    return { id: pi.id, number: pi.pi_number, total: Number(pi.grand_total) || 0, status: pi.status, created_at: pi.created_at, by: by.name || '', by_tier: by.tier || '',
      sent_at: pi.sent_at || null, sent_via: pi.sent_via || null, sent_by: sentBy.name || '', pdf_url: `/api/proforma-invoices/${encodeURIComponent(pi.id)}/pdf` };
  } catch (_) { return null; }
}
// 19 Dec 2026 (X3/X4): quotation documents carry prices. Roles without order money (services/money-visibility.js) do not
// open them; the AMC Coordinator keeps AMC quotations (AMC commercial information).
function quotePricesHidden(q, user) {
  const mv = require('../services/money-visibility'); if (!mv.hidesOrderMoney(user)) return false;
  return !(user.tier === 'amc_coordinator' && /amc/i.test(String(q.transaction_type || '')));
}
router.get('/customer-pos', requireModulePermission('quotations', 'V'), (req, res) => {
  // 1 Dec 2026 (Service Engineer role sheet): no quotation values / sales information for the service field team.
  if (['service_engineer'].includes(req.user.tier)) return res.status(403).json({ error: 'Customer POs are not part of the Service Engineer role' });
  // 19 Dec 2026 (X3/X4): customer POs carry order values - not for Production, Stores, the coordinators or IT.
  if (require('../services/money-visibility').hidesOrderMoney(req.user)) return res.status(403).json({ error: 'Customer POs carry order values and are not available to your role', code: 'MONEY_RESTRICTED' });
  ensureCustomerPo();
  const rows = db.prepare(`SELECT q.*, l.name AS lead_name, l.company AS lead_company, l.phone AS lead_phone, l.owner_id AS lead_owner_id, u.name AS owner_name, a.name AS approver_name
    FROM quotations q JOIN leads l ON l.id = q.lead_id LEFT JOIN users u ON u.id = l.owner_id LEFT JOIN users a ON a.id = q.approved_by
    WHERE q.status IN ('accepted', 'won') AND COALESCE(q.approval_status, 'not_required') IN ('approved', 'not_required')
    ORDER BY COALESCE(q.customer_response_at, q.updated_at) DESC LIMIT 500`).all();
  const items = [];
  for (const q of rows) {
    const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id);
    if (!lead || !quotationVisible(lead, req.user)) continue;
    const o = db.prepare('SELECT * FROM orders WHERE quote_id = ?').get(q.id) || null;
    const hasPo = !!(o && (o.customer_po_number || o.customer_po_file));
    const hist = o ? db.prepare('SELECT COUNT(*) AS n FROM customer_po_history WHERE order_id = ?').get(o.id).n : 0;
    const acceptedAt = Number(q.customer_response_at) || null;
    items.push({
      quotation_id: q.id, version: q.accepted_revision || q.version_number || 1, lead_id: q.lead_id, customer: q.lead_name || '', company: q.lead_company || '', phone: q.lead_phone || '',
      owner: q.owner_name || '', total: Number(q.total_amount) || 0, net: Number(q.net_amount) || 0, item: q.item || '',
      approval: q.approval_status === 'approved' ? { by: q.approver_name || 'Approver', at: Number(q.approved_at) || null } : null,
      accepted_at: acceptedAt, waiting_days: !hasPo && acceptedAt ? Math.max(0, Math.floor((Date.now() - acceptedAt) / 86400000)) : 0,
      status: hasPo ? 'received' : 'waiting', order_id: o ? o.id : null,
      po: hasPo ? { number: o.customer_po_number || '', date: Number(o.customer_po_date) || null, amount: o.customer_po_amount != null ? Number(o.customer_po_amount) : null,
        channel: o.customer_po_channel || '', received_at: Number(o.customer_po_received_at) || null, note: o.customer_po_note || '', has_file: !!o.customer_po_file,
        recorded_by: o.customer_po_recorded_by ? ((db.prepare('SELECT name FROM users WHERE id = ?').get(o.customer_po_recorded_by) || {}).name || '') : '',
        match: poMatch(o.customer_po_amount, q), versions: hist, ack_at: Number(o.po_ack_at) || null, payment_terms: o.payment_terms || '', delivery_date: Number(o.agreed_delivery_date) || null } : null,
      // 4 Dec 2026 (owner's testing sheet): the customer's PO and our proforma invoice shown one after the other.
      proforma: proformaFor(q.id),
    });
  }
  // 1 Dec 2026: PO mismatch issues (routes/po-issues.js) on each card; the Super Admin / State Head decide them.
  let issueMap = {}; try { issueMap = require('./po-issues').issuesFor(items.map((i) => i.quotation_id)); } catch (_) { issueMap = {}; }
  items.forEach((i) => { i.issue = issueMap[i.quotation_id] || null; if (i.issue) i.issue.can_decide = i.issue.status === 'open' && (req.user.role === 'admin' || req.user.tier === 'super_admin' || req.user.tier === 'state_head'); });
  const n = (f) => items.filter(f).length;
  res.json({ items, counts: { waiting: n((i) => i.status === 'waiting'), received: n((i) => i.status === 'received'), mismatch: n((i) => i.po && i.po.match && i.po.match.ok === false), missing_amount: n((i) => i.po && i.po.amount == null), issues_open: n((i) => i.issue && i.issue.status === 'open') }, channels: PO_CHANNELS, issue_types: require('./po-issues').PO_ISSUE_TYPES, can_decide_issues: req.user.role === 'admin' || ['super_admin', 'state_head'].includes(req.user.tier) });
});
router.get('/customer-po-file/:hid', requireModulePermission('quotations', 'V'), (req, res) => {
  // 23 Dec 2026 (DEF-IS-02): the PO file and its history carry order values: same rule as the list.
  if (require('../services/money-visibility').hidesOrderMoney(req.user)) return res.status(403).json({ error: 'Customer POs carry order values and are not available to your role', code: 'MONEY_RESTRICTED' });
  ensureCustomerPo();
  const h = db.prepare('SELECT * FROM customer_po_history WHERE id = ?').get(req.params.hid);
  if (!h || !h.file) return res.status(404).json({ error: 'Not found' });
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(h.quotation_id);
  if (!q || !quotationVisible(db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id), req.user)) return res.status(403).json({ error: 'Outside your access scope' });
  const fp = path.join(PO_UPLOAD_ROOT, path.basename(h.file)); if (!fs.existsSync(fp)) return res.status(404).json({ error: 'The file is missing' });
  res.download(fp, h.file);
});
router.get('/:id/customer-po-history', requireModulePermission('quotations', 'V'), (req, res) => {
  if (require('../services/money-visibility').hidesOrderMoney(req.user)) return res.status(403).json({ error: 'Customer POs carry order values and are not available to your role', code: 'MONEY_RESTRICTED' });
  ensureCustomerPo();
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id);
  if (!q || !quotationVisible(db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id), req.user)) return res.status(404).json({ error: 'Not found' });
  res.json({ history: db.prepare('SELECT h.*, u.name AS recorded_by_name FROM customer_po_history h LEFT JOIN users u ON u.id = h.recorded_by WHERE h.quotation_id = ? ORDER BY h.created_at DESC').all(q.id) });
});
// POST /api/quotations/:id/po-ack (1 Dec 2026, owner: "PO and quotation from both the customer and my company side"):
// the company's acknowledgement of the customer's PO - quotation, PO number / date / amount, agreed instalments - sent to
// the customer by e-mail (when on file) with a ready WhatsApp text, and recorded on the order.
router.post('/:id/po-ack', requireModulePermission('quotations', 'E'), async (req, res, next) => { try {
  ensureCustomerPo();
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id);
  if (!q) return res.status(404).json({ error: 'Quotation not found' });
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id);
  if (!quotationVisible(lead, req.user)) return res.status(403).json({ error: 'This quotation is outside your access scope' });
  const o = db.prepare('SELECT * FROM orders WHERE quote_id = ?').get(q.id);
  if (!o || !(o.customer_po_number || o.customer_po_amount)) return res.status(409).json({ error: 'Record the customer PO first' });
  const d = (ms) => (ms ? new Date(Number(ms)).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric' }) : '');
  const sdr = require('../services/salesman-discount-rule'); const plan = sdr.planText(sdr.planOf(q));
  const amt = Number(o.customer_po_amount) || Number(q.total_amount) || 0;
  const lines = [`Thank you for your purchase order${o.customer_po_number ? ` ${o.customer_po_number}` : ''}${o.customer_po_date ? ` dated ${d(o.customer_po_date)}` : ''}.`,
    `We confirm it against our quotation ${q.id}${q.item ? ` (${q.item})` : ''}${amt ? ` for Rs ${Math.round(amt).toLocaleString('en-IN')} incl. GST` : ''}. Our order reference is ${o.id}.`,
    plan ? `Payment as agreed: ${plan}.` : (o.payment_terms ? `Payment as agreed: ${o.payment_terms}.` : ''), 'We will keep you informed about production, dispatch and installation.'];
  const me = db.prepare('SELECT id, name, email, business_mobile_number AS phone FROM users WHERE id = ?').get(req.user.id) || req.user;
  const out = await require('../services/customer-messages').send({ lead, subject: `Order acknowledgement ${o.id} - your PO ${o.customer_po_number || ''}`.trim(), title: 'Purchase order received', lines, user: me, entity_type: 'order', entity_id: o.id, template: 'po_acknowledgement' });
  try { const cols = db.prepare('PRAGMA table_info(orders)').all().map((c) => c.name); if (!cols.includes('po_ack_at')) db.exec('ALTER TABLE orders ADD COLUMN po_ack_at INTEGER'); db.prepare('UPDATE orders SET po_ack_at = ? WHERE id = ?').run(Date.now(), o.id); } catch (_) { /* optional */ }
  res.json({ ok: true, order_id: o.id, ...out });
  } catch (e) { console.error('[customer-message]', e.message); if (!res.headersSent) res.status(500).json({ error: 'Could not send: ' + e.message }); }
});

router.post('/:id/customer-po', requireModulePermission('quotations', 'E'), (req, res, next) => {
  poUpload.any()(req, res, (err) => { if (err) return res.status(400).json({ error: err.message || 'PO file upload error' }); next(); });
}, (req, res) => {
  ensureCustomerPo();
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id);
  if (!q) return res.status(404).json({ error: 'Quotation not found' });
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id);
  if (!quotationVisible(lead, req.user)) return res.status(403).json({ error: 'This quotation is outside your access scope' });
  if (!['accepted', 'won'].includes(q.status)) return res.status(409).json({ error: 'Record the PO after the customer accepts the final quotation.' });
  const b = req.body || {}; const file = (req.files || [])[0];
  const clean = (v, n) => String(v == null ? '' : v).replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
  const poNumber = clean(b.po_number, 60); const poDate = b.po_date ? new Date(String(b.po_date).length === 10 ? `${b.po_date}T00:00:00+05:30` : b.po_date).getTime() : NaN;
  const amount = Number(String(b.po_amount || '').replace(/[^0-9.]/g, ''));
  const channel = PO_CHANNELS.includes(b.channel) ? b.channel : 'WhatsApp';
  const existing = db.prepare('SELECT * FROM orders WHERE quote_id = ?').get(q.id);
  const firstPo = !(existing && (existing.customer_po_number || existing.customer_po_file));
  const fail = (m) => { if (file) { try { fs.unlinkSync(file.path); } catch (_) {} } return res.status(400).json({ error: m }); };
  if (!poNumber) return fail('Type the PO number (as printed on the customer\'s PO).');
  if (!Number.isFinite(poDate)) return fail('Choose the PO date.');
  if (!(amount > 0)) return fail('Type the PO amount.');
  if (firstPo && !file) return fail('Attach the PO the customer sent (photo or PDF from WhatsApp).');
  const r = convertQuotationToOrder({ quotationId: q.id, user: req.user, files: file ? [file] : [],
    body: { customer_po_number: poNumber, customer_po_date: poDate, payment_terms: clean(b.payment_terms, 300) || undefined, agreed_delivery_date: b.delivery_date || undefined } });
  if (r.status >= 300) { if (file) { try { fs.unlinkSync(file.path); } catch (_) {} } return res.status(r.status).json(r.body); }
  const orderId = r.body.order_id || (db.prepare('SELECT id FROM orders WHERE quote_id = ?').get(q.id) || {}).id;
  const now = Date.now(); const note = clean(b.note, 300);
  db.prepare(`UPDATE orders SET customer_po_number = ?, customer_po_date = ?, customer_po_amount = ?, customer_po_channel = ?, customer_po_received_at = ?, customer_po_recorded_by = ?, customer_po_note = ?,
    customer_po_file = COALESCE(?, customer_po_file), updated_at = ? WHERE id = ?`).run(poNumber, poDate, amount, channel, now, req.user.id, note || null, file ? file.filename : null, now, orderId);
  const hid = db.prepare('INSERT INTO customer_po_history (order_id, quotation_id, po_number, po_date, po_amount, channel, file, note, recorded_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(orderId, q.id, poNumber, poDate, amount, channel, file ? file.filename : null, note || null, req.user.id, now).lastInsertRowid;
  const m = poMatch(amount, q);
  db.prepare('INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at) VALUES (?,?,?,?,?)').run(q.lead_id, req.user.id, 'note',
    `${firstPo ? 'Customer PO received' : 'Revised customer PO received'} on ${channel}: ${poNumber} dated ${new Date(poDate).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}, ₹${Math.round(amount).toLocaleString('en-IN')} for ${q.id} (order ${orderId})${m && !m.ok ? ` — differs from the quotation by ₹${Math.abs(m.diff).toLocaleString('en-IN')}` : ''}${note ? ` | ${note}` : ''}`, now);
  audit(req.user.id, firstPo ? 'customer_po_recorded' : 'customer_po_replaced', 'order', orderId, { quotation_id: q.id, po_number: poNumber, po_amount: amount, channel, history_id: hid, matches_quotation: m ? m.ok : null });
  // Accounts and the Super Admin hear about a PO, and at once when its amount differs from the quotation.
  try {
    const { insertNotification } = require('./notifications');
    db.prepare("SELECT id FROM users WHERE is_active = 1 AND (tier IN ('accounts', 'super_admin'))").all().forEach((u) => insertNotification('customer_po_received', 0, {
      entity_id: `${orderId}:${hid}:${u.id}`, lead_id: q.lead_id, user_id: u.id,
      title: `${m && !m.ok ? 'PO amount differs: ' : 'Customer PO: '}${poNumber} (${orderId})`,
      message: `${lead.name || ''}${lead.company ? ` (${lead.company})` : ''} sent PO ${poNumber} on ${channel} for ₹${Math.round(amount).toLocaleString('en-IN')} against ${q.id} (₹${Math.round(Number(q.total_amount) || 0).toLocaleString('en-IN')} incl. GST).${m && !m.ok ? ' The amounts differ: check before production.' : ''}` }));
  } catch (_) { /* bell is best-effort */ }
  // 4 Dec 2026 (owner's testing sheet, revised PO: "must edit and be able to send back to the person who sent this"): a
  // revised PO goes back to whoever recorded the earlier one and to the enquiry owner, with what changed.
  let sentBack = [];
  if (!firstPo) {
    try {
      const { insertNotification } = require('./notifications');
      const prev = existing || {};
      const to = [...new Set([prev.customer_po_recorded_by, lead.owner_id].filter(Boolean).map(Number))].filter((x) => x !== Number(req.user.id));
      const changes = [prev.customer_po_number !== poNumber ? `PO no. ${prev.customer_po_number || '—'} → ${poNumber}` : '', Number(prev.customer_po_amount) !== Number(amount) ? `amount ₹${Math.round(Number(prev.customer_po_amount) || 0).toLocaleString('en-IN')} → ₹${Math.round(amount).toLocaleString('en-IN')}` : '', file ? 'new PO file' : ''].filter(Boolean).join(', ') || 'details updated';
      to.forEach((uid) => insertNotification('customer_po_revised', 0, { entity_id: `${orderId}:${hid}:rev:${uid}`, lead_id: q.lead_id, user_id: uid,
        title: `Revised PO for ${orderId} from ${req.user.name || 'your manager'}`, message: `${changes}.${note ? ` Note: ${note}` : ''} Open Customer POs to see it.` }));
      sentBack = to.map((id) => (db.prepare('SELECT name FROM users WHERE id = ?').get(id) || {}).name).filter(Boolean);
    } catch (_) { /* bell is best-effort */ }
  }
  res.status(firstPo ? 201 : 200).json({ ok: true, order_id: orderId, first: firstPo, order_created: !existing, history_id: hid, match: m, sent_back_to: sentBack });
});

// GET /api/quotations/price-requests (28 Nov 2026): the salesman's customer-price requests and the Super Admin's
// answers - waiting / approved / changed (approved at another price) / sent_back / rejected - newest first.
// After start-up (this file must finish loading first: the State Head lookup uses its quotationVisible).
setTimeout(() => { try { require('../services/salesman-discount-rule').migratePending(); } catch (_) { /* next start-up */ } }, 2000).unref();
// GET /api/quotations/discount-rule?lead_id=: the salesman discount rule as it applies to this user and customer (for the
// call card: "up to 3% you send it yourself; above it the State Head <name> decides").
router.get('/discount-rule', requireModulePermission('quotations', 'V'), requireModulePermission('discount_approvals', 'V'), (req, res) => {
  const sdr = require('../services/salesman-discount-rule');
  const lead = req.query.lead_id ? db.prepare('SELECT * FROM leads WHERE id = ?').get(String(req.query.lead_id)) : null;
  if (req.query.lead_id && (!lead || !quotationVisible(lead, req.user))) {
    return res.status(403).json({ error: 'This lead is outside your access scope' });
  }
  const r = sdr.get(); const applies = sdr.appliesTo(req.user);
  const heads = applies && lead ? sdr.stateHeadsFor(lead) : [];
  res.json({ applies, enabled: r.enabled, self_max_pct: r.self_max_pct, max_instalments: sdr.MAX_INSTALMENTS, stages: sdr.STAGES,
    approver: applies ? (heads.length ? 'state_head' : 'super_admin') : 'super_admin', approver_label: applies && heads.length ? 'State Head' : 'Super Admin',
    approver_names: heads.map((u) => u.name),
    // 3 Dec 2026: when the Super Admin has set a Branch Head limit, discounts up to it go to the customer's Branch Head first.
    branch_head_max_pct: r.branch_head_max_pct, branch_head_names: applies && lead && r.branch_head_max_pct > 0 ? sdr.branchHeadsFor(lead, req.user.id).map((u) => u.name) : [] });
});

router.get('/price-requests', (req, res) => {
  ensureExpectedPriceColumns();
  const rows = db.prepare(`SELECT q.*, l.name AS lead_name, l.company AS lead_company, l.owner_id AS lead_owner_id FROM quotations q JOIN leads l ON l.id = q.lead_id
    WHERE (q.price_decision IS NOT NULL OR q.review_requested = 1 OR (q.approval_status IN ('pending', 'clarification_requested') AND COALESCE(q.discount_pct, 0) > 0))
    ORDER BY q.updated_at DESC LIMIT 300`).all();
  const isAdmin = req.user.tier === 'super_admin' || req.user.role === 'admin';
  const out = [];
  for (const q of rows) {
    const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id);
    if (!lead || !quotationVisible(lead, req.user)) continue;
    if (!isAdmin && ![q.created_by, q.lead_owner_id].map(Number).includes(Number(req.user.id))) continue;
    let dec = null; try { dec = q.price_decision ? JSON.parse(q.price_decision) : null; } catch (_) { dec = null; }
    const pending = q.approval_status === 'pending';
    const status = pending ? 'waiting' : q.approval_status === 'clarification_requested' ? 'sent_back' : q.approval_status === 'rejected' ? 'rejected' : (dec && dec.outcome === 'changed' ? 'changed' : 'approved');
    const lines = pending || !dec ? linePrices(db.prepare('SELECT * FROM quotation_items WHERE quotation_id = ? ORDER BY line_number ASC, id ASC').all(q.id)).map((l) => ({ ...l, asked_unit: l.unit, approved_unit: null })) : dec.lines;
    const sum = (k) => lines.reduce((a, l) => a + (Number(l[k]) || 0) * (l.qty || 1), 0);
    out.push({ id: q.id, lead_id: q.lead_id, customer: q.lead_company || q.lead_name || q.lead_id, status, reason: q.discount_reason || q.expected_price_reason || null,
      decision_note: (dec && !pending ? dec.note : null) || (!pending ? q.approval_reason : null) || null, decided_by: dec && !pending ? dec.by : null, decided_at: dec && !pending ? dec.at : null,
      created_at: q.created_at, lines, list_total: Math.round(sum('list_unit')), asked_total: Math.round(sum('asked_unit')), approved_total: status === 'approved' || status === 'changed' ? Math.round(sum('approved_unit')) : null,
      total_incl_gst: Number(q.total_amount) || null, quotation_status: q.status });
  }
  res.json({ items: out });
});

router.get('/:id', (req, res) => {
  if (!checkModulePermission(req.user, 'quotations', 'V')) {
    return res.status(403).json({ error: 'Your role tier is not permitted to perform this action' });
  }
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id);
  if (!q) return res.status(404).json({ error: 'Quotation not found' });
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id);
  if (!quotationVisible(lead, req.user)) return res.status(403).json({ error: 'This quotation is outside your access scope' });
  const creator = q.created_by ? db.prepare('SELECT name, tier FROM users WHERE id = ?').get(q.created_by) : null;
  const approver = q.approved_by ? db.prepare('SELECT name, tier FROM users WHERE id = ?').get(q.approved_by) : null;
  const techData = q.technical_data_id
    ? db.prepare('SELECT * FROM technical_data WHERE id = ?').get(q.technical_data_id)
    : (lead ? db.prepare('SELECT * FROM technical_data WHERE lead_id = ? ORDER BY created_at DESC LIMIT 1').get(lead.id) : null);
  const approvalHistory = db.prepare('SELECT * FROM quotation_discount_approvals WHERE quotation_id = ? ORDER BY created_at ASC').all(q.id);
  const revisions = db.prepare('SELECT * FROM quotation_revisions WHERE quotation_id = ? ORDER BY version_number DESC').all(q.id);
  // D-C (decided by project management; reversible): approvers are warned when an item's LIST price
  // is itself below its minimum margin floor. A yes/no only (no cost or margin figures), never sent
  // to Sales Engineers or other non-approver roles, and it does not change routing.
  const isApproverRole = req.user.role === 'admin' || ['super_admin', 'sales_head', 'sales_director', 'state_head', 'branch_head', 'sales_manager'].includes(req.user.tier);
  const marginFloorWarning = isApproverRole ? listPriceBelowMarginFloor(q.id) : undefined;

  res.json(sanitizeQuotationForUser({
    ...q,
    ...(isApproverRole ? { margin_floor_warning: marginFloorWarning } : {}),
    standard_deal: require('../services/standard-deal').isStandardDeal(q),
    lead_name: lead ? lead.name : null,
    company: lead ? lead.company : null,
    phone: lead ? lead.phone : null,
    email: lead ? lead.email : null,
    city: lead ? lead.city : null,
    state: lead ? lead.state : null,
    lead_product: lead ? lead.product : null,
    lead_category: lead ? lead.category : null,
    created_by_name: creator ? creator.name : null,
    created_by_tier: creator ? creator.tier : null,
    approved_by_name: approver ? approver.name : null,
    approved_by_tier: approver ? approver.tier : null,
    technical_data: checkModulePermission(req.user, 'technical_data', 'V') ? techData || null : null,
    approval_history: checkModulePermission(req.user, 'discount_approvals', 'V') ? approvalHistory : [],
    revisions: revisions.map((revision) => sanitizeRevisionForUser(revision, req.user)),
    // 28 Nov 2026: the machine lines (list price and the customer's price of each) for the Super Admin's price decision.
    items: db.prepare('SELECT line_number, item_name, description, quantity, unit_price, discount_pct, net_amount FROM quotation_items WHERE quotation_id = ? ORDER BY line_number ASC, id ASC').all(q.id),
  }, req.user));
});

// Quotations start as a Draft — creating one is just drafting it up, not telling the customer
// yet, so the lead's own pipeline stage doesn't move until it's actually sent (POST /:id/send).
router.post('/', (req, res) => {
  const {
    lead_id,
    item,
    amount,
    sent_via,
    valid_till,
    technical_data_id,
    technical_summary,
    product_code,
    product_category,
    transaction_type,
    base_selling_price,
    quantity,
    discount_pct: requestedDiscountPct,
    discount_reason: requestedDiscountReason,
    gst_pct,
    items: bodyItems,
    line_items: bodyLineItems,
  } = req.body || {};
  let discount_pct = requestedDiscountPct;
  let discount_reason = requestedDiscountReason;

  const rawItems = Array.isArray(bodyItems) && bodyItems.length > 0
    ? bodyItems
    : (Array.isArray(bodyLineItems) && bodyLineItems.length > 0 ? bodyLineItems : null);
  const quotationWorkflow = String((req.body || {}).quotation_workflow || '');

  if (!checkModulePermission(req.user, 'quotations', 'C')) {
    return res.status(403).json({ error: 'Your role is not permitted to create quotations' });
  }
  if (!lead_id || (amount === undefined && base_selling_price === undefined && !product_code && !rawItems)) {
    return res.status(400).json({ error: 'Lead and amount (or base_selling_price / product_code / items) are required' });
  }
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(lead_id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (!quotationVisible(lead, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });

  // Governed HOT leads require the Sales Manager hand-off before quotation preparation.
  // Leads without a governed workflow case retain the established CRM path.
  try { require('../services/sales-opportunity-workflow').assertQuotationAllowed(lead.id, 'create'); }
  catch (e) { return res.status(e.status || 500).json({ error: e.message, ...(e.code ? { code: e.code } : {}) }); }

  // Strict Sales Engineer boundary: SE can only create quotations for leads assigned to them
  if (req.user.role !== 'admin' && req.user.access_scope === 'self_leads_only' && lead.owner_id !== req.user.id) {
    return res.status(403).json({ error: 'You can only create quotations for leads assigned to you' });
  }

  // The Sales Engineer Generator is a controlled preparation flow. Keep the generic legacy
  // quotation API compatible, while enforcing requirement persistence and live catalog pricing
  // whenever the official generator workflow is used.
  if (quotationWorkflow === 'sales_engineer_preparation') {
    if (req.user.tier !== 'sales_engineer' && req.user.role !== 'admin' && req.user.tier !== 'super_admin') {
      return res.status(403).json({ error: 'This quotation preparation workflow is for Sales Engineers.' });
    }
    require('../services/machine-match').ensureColumns();
    const savedRequirement = db.prepare(`SELECT machine_requirement FROM technical_data WHERE lead_id = ?
      ORDER BY COALESCE(updated_at, created_at) DESC, id DESC LIMIT 1`).get(lead_id);
    let r = null;
    try { r = JSON.parse((savedRequirement && savedRequirement.machine_requirement) || 'null'); } catch (_) { r = null; }
    const packSizes = r && Array.isArray(r.pack_sizes) ? r.pack_sizes.filter((x) => Number(x && x.size) > 0) : [];
    const hasLegacyPackSize = !!(r && Number(r.pack_size) > 0);
    const productKnown = !!(r && (String(r.product_name || '').trim()
      || (r.product_type && (r.product_type !== 'other' || String(r.product_type_other || '').trim()))));
    const outputKnown = !!(r && (Number(r.output_value) > 0 || Number(r.speed_ppm) > 0));
    const packingKnown = !!(r && (r.pack_style || r.pack_material));
    const missing = [!productKnown && 'product', !packSizes.length && !hasLegacyPackSize && 'pack size', !outputKnown && 'output or speed', !packingKnown && 'packing style or material'].filter(Boolean);
    if (!savedRequirement || missing.length) {
      return res.status(400).json({ error: `Complete and save the customer requirement before preparing a quotation${missing.length ? `: ${missing.join(', ')}` : ''}.`, code: 'TECHNICAL_REQUIREMENTS_INCOMPLETE', missing });
    }
    const lines = rawItems || (product_code ? [{ product_code }] : []);
    if (!lines.length) return res.status(400).json({ error: 'Choose a machine from the approved price list.', code: 'PRICE_LIST_ITEM_REQUIRED' });
    for (const line of lines) {
      const code = String(line && (line.product_code || line.code) || '').trim();
      const pricedItem = code && db.prepare(`SELECT product_code, product_name, base_selling_price, gst_pct, transaction_type FROM product_price_list
        WHERE LOWER(TRIM(product_code)) = LOWER(TRIM(?)) AND is_active = 1`).get(code);
      if (!pricedItem || !(Number(pricedItem.base_selling_price) > 0)) {
        return res.status(400).json({ error: `Machine ${code || '(not selected)'} is not on the active approved price list. Refresh the price list and choose an available machine.`, code: 'PRICE_LIST_ITEM_UNAVAILABLE' });
      }
      if (pricedItem.gst_pct == null || !Number.isFinite(Number(pricedItem.gst_pct))) {
        return res.status(400).json({ error: `GST is not configured for ${pricedItem.product_name}. Ask Accounts to update the approved tax data.`, code: 'PRICE_LIST_TAX_MISSING' });
      }
    }
  }

  // Auto-inherit technical_data_id from lead if not explicitly provided
  let finalTechDataId = technical_data_id ? Number(technical_data_id) : null;
  if (technical_data_id !== undefined && technical_data_id !== null && technical_data_id !== '') {
    if (!Number.isSafeInteger(finalTechDataId) || finalTechDataId <= 0) {
      return res.status(400).json({ error: 'technical_data_id must be a valid technical requirements record ID' });
    }
    const explicitTech = db.prepare('SELECT id, lead_id FROM technical_data WHERE id = ?').get(finalTechDataId);
    if (!explicitTech) return res.status(404).json({ error: 'Technical requirements record not found' });
    if (String(explicitTech.lead_id) !== String(lead_id)) {
      return res.status(400).json({ error: 'Technical requirements must belong to the quotation lead' });
    }
  } else {
    const existingTech = db.prepare('SELECT id FROM technical_data WHERE lead_id = ? ORDER BY created_at DESC LIMIT 1').get(lead_id);
    if (existingTech) finalTechDataId = existingTech.id;
  }

  // Auto-inherit/compose technical_summary if not provided
  let finalTechSummary = technical_summary ? String(technical_summary).trim() : null;
  if (!finalTechSummary && finalTechDataId) {
    const td = db.prepare('SELECT technical_input, pouch_type, filling_range, speed_ppm, sealing_type, electrical_spec, compressed_air, nitrogen_flushing, product_sample_details FROM technical_data WHERE id = ?').get(finalTechDataId);
    if (td) {
      const parts = [];
      if (td.technical_input) parts.push(`Model: ${td.technical_input}`);
      if (td.product_sample_details) parts.push(`Product: ${td.product_sample_details}`);
      if (td.pouch_type) parts.push(`Format: ${td.pouch_type}`);
      if (td.filling_range) parts.push(`Range: ${td.filling_range}`);
      if (td.speed_ppm) parts.push(`Speed: ${td.speed_ppm}`);
      if (td.sealing_type) parts.push(`Sealing: ${td.sealing_type}`);
      if (td.electrical_spec) parts.push(`Power: ${td.electrical_spec}`);
      if (td.compressed_air) parts.push(`Air: ${td.compressed_air}`);
      if (td.nitrogen_flushing && td.nitrogen_flushing !== 'Not Required') parts.push(`Flushing: ${td.nitrogen_flushing}`);
      finalTechSummary = parts.join(' | ');
    }
  }

  const fallbackItemName = (item && String(item).trim()) ? String(item).trim() : (lead.product ? String(lead.product).trim() : 'Industrial Packaging Machinery');

  // Commercial & Discount Calculation (Section 3.3 Step 1 — supports single or multi-product items)
  const effectiveQty = quantity !== undefined ? quantity : req.body?.quantity_num;
  const expected = resolveExpectedPrice(req.body || {}, rawItems, (itemsNoDisc) => calculateQuotationCommercials({
    item: fallbackItemName, product_code, product_category: product_category || lead.category || null,
    transaction_type: transaction_type || 'machine_quotation', base_selling_price, quantity: effectiveQty,
    discount_pct: 0, gst_pct, amount, items: itemsNoDisc,
  }));
  if (expected.error) return res.status(400).json({ error: expected.error, code: 'INVALID_EXPECTED_PRICE' });
  if (!expected.skip) {
    discount_pct = expected.discount_pct;
    discount_reason = expected.reason;
  }
  // Lines without an explicit heading: the heading is composed from the lines (as on revision), not taken from the
  // enquiry's product interest. Before (7 Nov 2026) Quick Call & Quote quotations for bagging machines were headed
  // 'Carton Sealer' on the PDF, the e-mail and the order.
  const headingFromLines = Boolean(rawItems && rawItems.length > 0 && !(item && String(item).trim()));
  const comm = calculateQuotationCommercials({
    item: headingFromLines ? null : fallbackItemName,
    product_code,
    product_category: product_category || lead.category || null,
    transaction_type: transaction_type || 'machine_quotation',
    base_selling_price,
    quantity: effectiveQty,
    discount_pct,
    gst_pct,
    amount,
    items: rawItems,
  });

  const finalItem = (rawItems && rawItems.length > 0 && (!item || !String(item).trim()))
    ? comm.item_summary
    : fallbackItemName;

  const hasExplicitCommercials = Boolean(
    rawItems ||
    base_selling_price !== undefined ||
    discount_pct !== undefined ||
    product_code
  );
  // Preserve exact legacy `amount` string if caller passed only `amount` without explicit commercials;
  // otherwise store final total_amount (inclusive of GST after discount) for downstream order/display consistency.
  const finalAmountStr = (!hasExplicitCommercials && amount !== undefined)
    ? String(amount)
    : String(comm.total_amount);

  // Discount Authority, High-Value Threshold, Margin & Floor Price Checks (Section 3.3 Step 2 & Step 3)
  const creatorPolicy = getEffectiveDiscountPolicy(req.user, {
    product_category: comm.product_category,
    branch_or_state: lead.state || req.user.state,
    transaction_type: comm.transaction_type,
  });
  const effectiveCheckPct = Math.max(comm.discount_pct || 0, comm.max_line_discount_pct || 0);
  // Salesman discount rule (1 Dec 2026, services/salesman-discount-rule.js): a Sales Engineer may give up to the rule's
  // % himself; above it the State Head of the customer's state decides (Super Admin when there is none).
  const sdr = require('../services/salesman-discount-rule'); sdr.ensureColumns();
  const ruleOn = sdr.appliesTo(req.user);
  if (ruleOn) creatorPolicy.max_discount_pct = Math.max(sdr.get().self_max_pct, req.user.tier === 'sales_engineer' ? 0 : Number(creatorPolicy.max_discount_pct) || 0);
  let planIn; try { planIn = sdr.cleanPlan((req.body || {}).payment_plan); } catch (e) { return res.status(e.status || 400).json({ error: e.message, code: e.code || 'BAD_PAYMENT_PLAN' }); }
  const exceedsDiscountLimit = effectiveCheckPct > creatorPolicy.max_discount_pct;
  const belowMinMargin = Boolean(comm.below_min_margin) && req.user.tier !== 'super_admin' && req.user.role !== 'admin';
  const belowFloorPrice = Boolean(comm.below_floor_price) && req.user.tier !== 'super_admin' && req.user.role !== 'admin';
  const highValueLimit = Number(creatorPolicy.high_value_threshold) || 2500000;
  const exceedsHighValue = comm.total_amount >= highValueLimit && !['super_admin', 'sales_head', 'sales_director'].includes(req.user.tier) && req.user.role !== 'admin';
  // D-B (decided by project management; reversible): an item not on the price list needs approval at
  // any price, routed by the existing levels (Branch Head and up). Super Admin is exempt, as for the
  // margin and floor rules.
  const handTypedItem = Boolean(comm.price_list_unmatched) && req.user.tier !== 'super_admin' && req.user.role !== 'admin';
  // Owner (3 Nov 2026): a price the customer asks for, below the quotation value, is decided by the Super Admin,
  // whatever the engineer's own discount limit. Discounts typed directly by managers keep the approval ladder.
  // 28 Nov 2026: a customer's price typed per machine (line discount) is decided by the Super Admin too.
  const lineAsk = Array.isArray(rawItems) && rawItems.some((l) => l && Number(l.discount_pct) > 0);
  // 28 Nov 2026 (owner): the salesman may send any quotation to the Super Admin for approval, also at the list price.
  const reviewRequested = (req.body || {}).request_approval === true && req.user.tier !== 'super_admin' && req.user.role !== 'admin';
  let customerPriceRequest = (((!expected.skip && Number(expected.discount_pct) > 0) || lineAsk) && req.user.tier !== 'super_admin' && req.user.role !== 'admin') || reviewRequested;
  const ruleRoute = ruleOn ? sdr.route({ pct: effectiveCheckPct, reviewRequested, lead, creatorId: req.user.id, noBranch: belowFloorPrice || handTypedItem || exceedsHighValue || belowMinMargin }) : null;
  if (ruleOn) customerPriceRequest = false; // the rule decides instead: within the limit no approval, above it the State Head

  if (effectiveCheckPct > 0 && (!ruleOn || effectiveCheckPct > creatorPolicy.max_discount_pct) && (!discount_reason || !String(discount_reason).trim())) {
    return res.status(400).json({
      error: `A discount_reason justification is required when applying a discount (${effectiveCheckPct}%).`,
      code: 'DISCOUNT_REASON_REQUIRED',
      allowed_max_discount_pct: creatorPolicy.max_discount_pct,
    });
  }

  let approvalStatus = effectiveCheckPct > 0 ? 'approved' : 'not_required';
  let requiredApproverTier = null;
  let currentApproverTier = null;
  let approvedDiscountPct = effectiveCheckPct <= creatorPolicy.max_discount_pct && !customerPriceRequest ? comm.discount_pct : null;

  if (exceedsDiscountLimit || belowMinMargin || belowFloorPrice || exceedsHighValue || handTypedItem || customerPriceRequest || (ruleRoute && ruleRoute.needs)) {
    const routing = resolveRequiredApproverTier(effectiveCheckPct, {
      product_category: comm.product_category,
      branch_or_state: lead.state || req.user.state,
      transaction_type: comm.transaction_type,
      creatorTier: req.user.tier,
    });
    approvalStatus = 'pending';
    approvedDiscountPct = null;
    if (ruleOn) {
      // Every other approval a salesman's quotation needs (discount above the limit, the review tick, a custom machine,
      // a high value) goes to the State Head of the customer's state; to the Super Admin when there is none.
      requiredApproverTier = (ruleRoute && ruleRoute.tier) || (sdr.stateHeadsFor(lead).length ? 'state_head' : 'super_admin');
    } else if (belowFloorPrice || customerPriceRequest) {
      requiredApproverTier = 'super_admin';
    } else if (belowMinMargin && routing.required_approver_tier !== 'super_admin' && effectiveCheckPct > 10) {
      requiredApproverTier = 'super_admin';
    } else if (exceedsHighValue && !['sales_head', 'super_admin'].includes(routing.required_approver_tier)) {
      requiredApproverTier = 'sales_head';
    } else {
      requiredApproverTier = routing.required_approver_tier;
    }
    currentApproverTier = requiredApproverTier;
  }

  const id = nextQId();
  const now = Date.now();
  db.prepare(`
    INSERT INTO quotations (
      id, lead_id, item, amount, sent_via, valid_till, status, created_by,
      technical_data_id, technical_summary,
      product_code, product_category, transaction_type,
      base_selling_price, quantity, gross_amount,
      discount_pct, discount_amount, approved_discount_pct, discount_reason,
      net_amount, gst_pct, gst_amount, total_amount,
      unit_cost, margin_pct,
      approval_status, required_approver_tier, current_approver_tier,
      version_number, updated_at, created_at
    ) VALUES (
      ?,?,?,?,?,?,?,?,
      ?,?,
      ?,?,?,
      ?,?,?,
      ?,?,?,?,
      ?,?,?,?,
      ?,?,
      ?,?,?,
      1,?,?
    )
  `).run(
    // Super Admin audit S2: a draft has no "sent via" until it is actually shared (was defaulted to 'WhatsApp').
    id, lead_id, finalItem, finalAmountStr, sent_via || null, valid_till || null, 'draft', req.user.id,
    finalTechDataId, finalTechSummary || null,
    comm.product_code, comm.product_category, comm.transaction_type,
    comm.base_selling_price, comm.quantity, comm.gross_amount,
    comm.discount_pct, comm.discount_amount, approvedDiscountPct, discount_reason ? String(discount_reason).trim() : null,
    comm.net_amount, comm.gst_pct, comm.gst_amount, comm.total_amount,
    comm.unit_cost, comm.margin_pct,
    approvalStatus, requiredApproverTier, currentApproverTier,
    now, now
  );

  saveQuotationItems(id, comm.items, requestedPriceListIds(rawItems, product_code));
  // Creating a draft satisfies the pending customer request to prepare a quotation; sending it
  // and tracking the customer's reply continue through the existing quotation lifecycle.
  const fulfilledRequests = db.prepare(`SELECT id, response_status FROM lead_actions
    WHERE lead_id = ? AND customer_response = 'wants_quotation' AND response_status IN ('awaiting_action','in_progress')
      AND COALESCE(communication_at, created_at) <= ?`).all(lead.id, now);
  if (fulfilledRequests.length) {
    const resolveRequest = db.prepare("UPDATE lead_actions SET response_status = 'resolved', response_status_note = ?, response_updated_at = ?, response_updated_by = ? WHERE id = ?");
    fulfilledRequests.forEach((request) => {
      resolveRequest.run(`Quotation ${id} prepared`, now, req.user.id, request.id);
      audit(req.user.id, 'customer_response_status_changed', 'lead_action', request.id, { lead_id: lead.id, previous_status: request.response_status, new_status: 'resolved', quotation_id: id });
    });
  }
  if (reviewRequested) { ensureExpectedPriceColumns(); db.prepare('UPDATE quotations SET review_requested = 1 WHERE id = ?').run(id); }
  if (ruleOn && approvalStatus === 'pending' && ['state_head', 'branch_head'].includes(requiredApproverTier)) db.prepare('UPDATE quotations SET approval_rule = ? WHERE id = ?').run(requiredApproverTier, id);
  if (planIn.plan) db.prepare('UPDATE quotations SET payment_plan = ? WHERE id = ?').run(JSON.stringify(planIn.plan), id);
  if (lead.owner_id === req.user.id) applyStandardTerms({ id }, lead, req.body || {}, req.user);

  if (approvalStatus === 'pending') {
    const reasonLabel = ruleOn && requiredApproverTier === 'branch_head'
      ? `Discount ${Math.round(effectiveCheckPct * 100) / 100}% is within the Branch Head's limit: the Branch Head decides`
      : ruleOn && requiredApproverTier === 'state_head' && belowFloorPrice ? 'Below the machine floor price: the State Head decides'
      : ruleOn && requiredApproverTier === 'state_head'
      ? (effectiveCheckPct > creatorPolicy.max_discount_pct ? `Discount ${Math.round(effectiveCheckPct * 100) / 100}% is above the salesman's ${creatorPolicy.max_discount_pct}%: the State Head decides` : 'Salesman asked the State Head to approve this quotation')
      : reviewRequested && !handTypedItem && !lineAsk && !(Number(comm.discount_pct) > 0)
      ? 'Salesman asked the Super Admin to approve this quotation'
      : belowFloorPrice
      ? 'Below machine floor price threshold'
      : exceedsHighValue
        ? `High-value quotation (₹${comm.total_amount} >= ₹${highValueLimit})`
        : (handTypedItem && !exceedsDiscountLimit && !belowMinMargin)
          ? 'Item not on the price list (hand-typed): price needs approval'
          : 'Margin/discount threshold approval request';
    db.prepare(`
      INSERT INTO quotation_discount_approvals (
        quotation_id, version_number, requested_by, requested_by_tier,
        requested_discount_pct, discount_amount, base_amount, net_amount,
        discount_reason, action, actor_id, actor_name, actor_tier,
        escalated_to_tier, remarks, created_at, target_approver_tier
      ) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, 'submitted', ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, req.user.id, req.user.tier,
      comm.discount_pct, comm.discount_amount, comm.gross_amount, comm.net_amount,
      discount_reason ? String(discount_reason).trim() : reasonLabel,
      req.user.id, req.user.name, req.user.tier,
      requiredApproverTier,
      `Auto-routed to ${requiredApproverTier} (${reasonLabel}; Requested ${comm.discount_pct}% vs limit ${creatorPolicy.max_discount_pct}%)`,
      now, requiredApproverTier || 'super_admin'
    );
    notifyQuotationApprovalRequest(db.prepare('SELECT * FROM quotations WHERE id = ?').get(id), lead.owner_id);
  }

  if (!expected.skip) {
    ensureExpectedPriceColumns();
    db.prepare('UPDATE quotations SET expected_price = ?, expected_price_reason = ? WHERE id = ?').run(expected.expected_price, expected.reason, id);
  }

  audit(req.user.id, 'quotation_created', 'quotation', id, {
    lead_id,
    expected_price: expected.skip ? undefined : expected.expected_price,
    item: finalItem,
    amount: finalAmountStr,
    discount_pct: comm.discount_pct,
    total_amount: comm.total_amount,
    item_count: comm.items.length,
    approval_status: approvalStatus,
    required_approver_tier: requiredApproverTier,
    technical_data_id: finalTechDataId,
  });

  try { require('../services/sales-opportunity-workflow').quotationCreated(req.user, lead_id, id); }
  catch (e) { console.error('[sales workflow] quote link update failed', e.message); }

  res.status(201).json({
    id,
    item: finalItem,
    amount: finalAmountStr,
    technical_data_id: finalTechDataId,
    technical_summary: finalTechSummary,
    base_selling_price: comm.base_selling_price,
    quantity: comm.quantity,
    gross_amount: comm.gross_amount,
    discount_pct: comm.discount_pct,
    discount_amount: comm.discount_amount,
    approved_discount_pct: approvedDiscountPct,
    net_amount: comm.net_amount,
    gst_pct: comm.gst_pct,
    gst_amount: comm.gst_amount,
    total_amount: comm.total_amount,
    below_floor_price: comm.below_floor_price,
    below_min_margin: comm.below_min_margin,
    approval_status: approvalStatus,
    required_approver_tier: requiredApproverTier,
    current_approver_tier: currentApproverTier,
    // Who will actually decide (two-panel model: the Super Admin when nobody in the policy role covers the customer).
    effective_approver_tier: effectiveApproverTier({ approval_status: approvalStatus, required_approver_tier: requiredApproverTier, current_approver_tier: currentApproverTier }, lead),
    version_number: 1,
    expected_price: expected.skip ? null : expected.expected_price,
    expected_price_reason: expected.skip ? null : expected.reason,
    list_amount: comm.gross_amount,
    items: getQuotationItems(id, req.user),
  });
});

// PUT / PATCH /api/quotations/:id — Edit quotation commercial terms, record version history in
// quotation_revisions, and enforce Section 3.3 Step 6 (post-approval edit re-approval gate).
function handleQuotationRevisionUpdate(req, res) {
  if (!checkModulePermission(req.user, 'quotations', 'E')) {
    return res.status(403).json({ error: 'Your role tier is not permitted to perform this action' });
  }
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id);
  if (!q) return res.status(404).json({ error: 'Quotation not found' });
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id);
  if (!quotationVisible(lead, req.user)) return res.status(403).json({ error: 'This quotation is outside your access scope' });
  if (q.status === 'won') return res.status(409).json({ error: 'Won quotations cannot be modified' });

  const body = { ...(req.body || {}) };
  const rawItems = Array.isArray(body.items) && body.items.length > 0
    ? body.items
    : (Array.isArray(body.line_items) && body.line_items.length > 0 ? body.line_items : null);

  // D4 B2: an expected price is converted to a header discount % before the normal revision logic.
  const expected = resolveExpectedPrice(body, rawItems, (itemsNoDisc) => {
    let calcItems = itemsNoDisc;
    if (!calcItems) {
      const rows = db.prepare('SELECT * FROM quotation_items WHERE quotation_id = ? ORDER BY line_number ASC, id ASC').all(q.id);
      if (rows.length > 1 && body.base_selling_price === undefined) calcItems = rows.map((r) => ({ ...r, discount_pct: 0 }));
    }
    return calculateQuotationCommercials({
      item: (rawItems && body.item === undefined) ? null : (body.item !== undefined ? String(body.item).trim() : q.item),
      product_code: body.product_code !== undefined ? body.product_code : q.product_code,
      product_category: body.product_category !== undefined ? body.product_category : (q.product_category || lead.category),
      transaction_type: body.transaction_type !== undefined ? body.transaction_type : (q.transaction_type || 'machine_quotation'),
      base_selling_price: body.base_selling_price !== undefined ? body.base_selling_price : (q.base_selling_price || q.amount),
      quantity: body.quantity !== undefined ? Math.max(1, parseInt(body.quantity, 10) || 1) : (q.quantity || 1),
      discount_pct: 0,
      gst_pct: body.gst_pct !== undefined ? parseFloat(body.gst_pct) : (q.gst_pct ?? 18),
      amount: body.amount !== undefined ? body.amount : q.amount,
      items: calcItems,
    });
  });
  if (expected.error) return res.status(400).json({ error: expected.error, code: 'INVALID_EXPECTED_PRICE' });
  if (!expected.skip) {
    body.discount_pct = expected.discount_pct;
    body.discount_reason = expected.reason;
    if (!body.change_reason) body.change_reason = `Customer expected price ${expected.expected_price}${expected.reason ? `: ${expected.reason}` : ''}`;
  }

  let itemsForCalc = rawItems;
  if (!itemsForCalc) {
    const existingRows = db.prepare('SELECT * FROM quotation_items WHERE quotation_id = ? ORDER BY line_number ASC, id ASC').all(q.id);
    if (existingRows.length > 1 && body.base_selling_price === undefined) {
      itemsForCalc = existingRows.map((r) => ({
        ...r,
        discount_pct: body.discount_pct !== undefined ? parseFloat(body.discount_pct) || 0 : r.discount_pct,
        gst_pct: body.gst_pct !== undefined ? parseFloat(body.gst_pct) : r.gst_pct,
      }));
    }
  }

  const nextItemInput = body.item !== undefined ? String(body.item).trim() : q.item;
  const nextQty = body.quantity !== undefined ? Math.max(1, parseInt(body.quantity, 10) || 1) : (q.quantity || 1);
  const nextBasePrice = body.base_selling_price !== undefined ? body.base_selling_price : (q.base_selling_price || q.amount);
  const nextDiscPct = body.discount_pct !== undefined ? parseFloat(body.discount_pct) || 0 : (q.discount_pct || 0);
  const nextGstPct = body.gst_pct !== undefined ? parseFloat(body.gst_pct) : (q.gst_pct ?? 18);
  const nextDiscReason = body.discount_reason !== undefined ? (body.discount_reason ? String(body.discount_reason).trim() : null) : q.discount_reason;

  const comm = calculateQuotationCommercials({
    // New lines without an explicit header name: let the summary be composed from those lines
    // (as on create). Passing the old q.item here kept the previous revision's product name.
    item: (rawItems && body.item === undefined) ? null : nextItemInput,
    product_code: body.product_code !== undefined ? body.product_code : q.product_code,
    product_category: body.product_category !== undefined ? body.product_category : (q.product_category || lead.category),
    transaction_type: body.transaction_type !== undefined ? body.transaction_type : (q.transaction_type || 'machine_quotation'),
    base_selling_price: nextBasePrice,
    quantity: nextQty,
    discount_pct: nextDiscPct,
    gst_pct: nextGstPct,
    amount: body.amount !== undefined ? body.amount : q.amount,
    items: itemsForCalc,
  });

  const nextItem = (rawItems && rawItems.length > 0 && body.item === undefined)
    ? comm.item_summary
    : nextItemInput;

  const creatorPolicy = getEffectiveDiscountPolicy(req.user, {
    product_category: comm.product_category,
    branch_or_state: lead.state || req.user.state,
    transaction_type: comm.transaction_type,
  });

  const commercialsChanged =
    Boolean(rawItems) ||
    Math.abs((Number(q.discount_pct) || 0) - comm.discount_pct) > 0.001 ||
    Math.abs((Number(q.base_selling_price) || 0) - comm.base_selling_price) > 0.01 ||
    Math.abs((Number(q.total_amount) || 0) - comm.total_amount) > 0.01 ||
    (Number(q.quantity) || 1) !== comm.quantity;

  const effectiveCheckPct = Math.max(comm.discount_pct || 0, comm.max_line_discount_pct || 0);
  // Salesman discount rule (1 Dec 2026, services/salesman-discount-rule.js): a Sales Engineer may give up to the rule's
  // % himself; above it the State Head of the customer's state decides (Super Admin when there is none).
  const sdr = require('../services/salesman-discount-rule'); sdr.ensureColumns();
  const ruleOn = sdr.appliesTo(req.user);
  if (ruleOn) creatorPolicy.max_discount_pct = Math.max(sdr.get().self_max_pct, req.user.tier === 'sales_engineer' ? 0 : Number(creatorPolicy.max_discount_pct) || 0);
  let planIn; try { planIn = sdr.cleanPlan((req.body || {}).payment_plan); } catch (e) { return res.status(e.status || 400).json({ error: e.message, code: e.code || 'BAD_PAYMENT_PLAN' }); }
  const exceedsDiscountLimit = effectiveCheckPct > creatorPolicy.max_discount_pct;
  const belowMinMargin = Boolean(comm.below_min_margin) && req.user.tier !== 'super_admin' && req.user.role !== 'admin';
  const belowFloorPrice = Boolean(comm.below_floor_price) && req.user.tier !== 'super_admin' && req.user.role !== 'admin';
  const highValueLimit = Number(creatorPolicy.high_value_threshold) || 2500000;
  const exceedsHighValue = comm.total_amount >= highValueLimit && !['super_admin', 'sales_head', 'sales_director'].includes(req.user.tier) && req.user.role !== 'admin';
  const handTypedItem = Boolean(comm.price_list_unmatched) && req.user.tier !== 'super_admin' && req.user.role !== 'admin';
  // Owner (3 Nov 2026): the customer calls back and asks for a lower price; the engineer enters it here and the
  // Super Admin decides (see the create route).
  // 28 Nov 2026: a customer's price typed per machine (line discount) is decided by the Super Admin too.
  const lineAsk = Array.isArray(rawItems) && rawItems.some((l) => l && Number(l.discount_pct) > 0);
  // 28 Nov 2026 (owner): the salesman may send any quotation to the Super Admin for approval, also at the list price.
  const reviewRequested = (req.body || {}).request_approval === true && req.user.tier !== 'super_admin' && req.user.role !== 'admin';
  let customerPriceRequest = (((!expected.skip && Number(expected.discount_pct) > 0) || lineAsk) && req.user.tier !== 'super_admin' && req.user.role !== 'admin') || reviewRequested;
  const ruleRoute = ruleOn ? sdr.route({ pct: effectiveCheckPct, reviewRequested, lead, creatorId: req.user.id, noBranch: belowFloorPrice || handTypedItem || exceedsHighValue || belowMinMargin }) : null;
  if (ruleOn) customerPriceRequest = false;

  if (exceedsDiscountLimit && !nextDiscReason) {
    return res.status(400).json({
      error: `Requested discount (${effectiveCheckPct}%) exceeds your permitted authority (${creatorPolicy.max_discount_pct}%). A discount_reason justification is required.`,
      code: 'DISCOUNT_REASON_REQUIRED',
    });
  }

  const now = Date.now();
  const prevVersion = Number(q.version_number) || 1;
  const nextVersion = commercialsChanged ? prevVersion + 1 : prevVersion;
  const revisionReason = body.change_reason || body.revision_reason || nextDiscReason || 'Commercial revision';
  const previousItems = commercialsChanged
    ? db.prepare('SELECT * FROM quotation_items WHERE quotation_id = ? ORDER BY line_number ASC, id ASC').all(q.id)
    : null;

  let nextApprovalStatus = q.approval_status || 'not_required';
  let nextRequiredTier = q.required_approver_tier;
  let nextCurrentTier = q.current_approver_tier;
  let nextApprovedDiscountPct = q.approved_discount_pct;
  let nextApprovedBy = q.approved_by;
  let nextApprovedAt = q.approved_at;
  let nextStatus = q.status;

  const requiresFreshApproval =
    (ruleRoute && ruleRoute.needs && (commercialsChanged || reviewRequested)) ||
    customerPriceRequest ||
    exceedsDiscountLimit ||
    belowMinMargin ||
    belowFloorPrice ||
    exceedsHighValue ||
    (handTypedItem && commercialsChanged) ||
    (q.approval_status === 'approved' && commercialsChanged && effectiveCheckPct > creatorPolicy.max_discount_pct);

  if (requiresFreshApproval) {
    const routing = resolveRequiredApproverTier(effectiveCheckPct, {
      product_category: comm.product_category,
      branch_or_state: lead.state || req.user.state,
      transaction_type: comm.transaction_type,
      creatorTier: req.user.tier,
    });
    nextApprovalStatus = 'pending';
    if (ruleOn) {
      nextRequiredTier = (ruleRoute && ruleRoute.tier) || (sdr.stateHeadsFor(lead).length ? 'state_head' : 'super_admin');
    } else if (belowFloorPrice || customerPriceRequest) {
      nextRequiredTier = 'super_admin';
    } else if (belowMinMargin && routing.required_approver_tier !== 'super_admin' && effectiveCheckPct > 10) {
      nextRequiredTier = 'super_admin';
    } else if (exceedsHighValue && !['sales_head', 'super_admin'].includes(routing.required_approver_tier)) {
      nextRequiredTier = 'sales_head';
    } else {
      nextRequiredTier = routing.required_approver_tier;
    }
    nextCurrentTier = nextRequiredTier;
    nextApprovedDiscountPct = null;
    nextApprovedBy = null;
    nextApprovedAt = null;
    if (nextStatus === 'sent' || nextStatus === 'viewed') nextStatus = 'draft';

  } else if (commercialsChanged && effectiveCheckPct <= creatorPolicy.max_discount_pct) {
    nextApprovalStatus = effectiveCheckPct > 0 ? 'approved' : 'not_required';
    nextRequiredTier = null;
    nextCurrentTier = null;
    nextApprovedDiscountPct = comm.discount_pct;
  }

  const finalAmountStr = String(comm.total_amount);

  const carriedPriceListIds = existingPriceListIds(q.id);
  const persistRevision = db.transaction(() => {
    if (commercialsChanged) {
      archiveQuotationVersion(q, { reason: revisionReason, previousItems, actorId: req.user.id, now });
    }

    if (requiresFreshApproval) {
      db.prepare(`
        INSERT INTO quotation_discount_approvals (
          quotation_id, version_number, requested_by, requested_by_tier,
          requested_discount_pct, discount_amount, base_amount, net_amount,
          discount_reason, action, actor_id, actor_name, actor_tier,
          escalated_to_tier, remarks, created_at, target_approver_tier
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'resubmitted', ?, ?, ?, ?, ?, ?, ?)
      `).run(
        q.id, nextVersion, req.user.id, req.user.tier,
        comm.discount_pct, comm.discount_amount, comm.gross_amount, comm.net_amount,
        nextDiscReason, req.user.id, req.user.name, req.user.tier,
        nextRequiredTier, `Revision v${nextVersion} requires fresh approval (${comm.discount_pct}% discount)`, now, nextRequiredTier || 'super_admin'
      );
    }

    db.prepare(`
      UPDATE quotations SET
        item = ?, amount = ?, valid_till = ?, technical_summary = ?,
        product_code = ?, product_category = ?, transaction_type = ?,
        base_selling_price = ?, quantity = ?, gross_amount = ?,
        discount_pct = ?, discount_amount = ?, approved_discount_pct = ?, discount_reason = ?,
        net_amount = ?, gst_pct = ?, gst_amount = ?, total_amount = ?,
        unit_cost = ?, margin_pct = ?,
        status = ?, approval_status = ?, required_approver_tier = ?, current_approver_tier = ?,
        approved_by = ?, approved_at = ?, version_number = ?, updated_at = ?
      WHERE id = ?
    `).run(
      nextItem, finalAmountStr, body.valid_till !== undefined ? body.valid_till : q.valid_till,
      body.technical_summary !== undefined ? body.technical_summary : q.technical_summary,
      comm.product_code, comm.product_category, comm.transaction_type,
      comm.base_selling_price, comm.quantity, comm.gross_amount,
      comm.discount_pct, comm.discount_amount, nextApprovedDiscountPct, nextDiscReason,
      comm.net_amount, comm.gst_pct, comm.gst_amount, comm.total_amount,
      comm.unit_cost, comm.margin_pct,
      nextStatus, nextApprovalStatus, nextRequiredTier, nextCurrentTier,
      nextApprovedBy, nextApprovedAt, nextVersion, now,
      q.id
    );

    saveQuotationItems(q.id, comm.items, (rawItems || body.product_code !== undefined) ? requestedPriceListIds(rawItems, body.product_code) : carriedPriceListIds);
    audit(req.user.id, 'quotation_revised', 'quotation', q.id, {
      previous_version: prevVersion,
      new_version: nextVersion,
      previous_discount_pct: q.discount_pct,
      new_discount_pct: comm.discount_pct,
      total_amount: comm.total_amount,
      approval_status: nextApprovalStatus,
      required_approver_tier: nextRequiredTier,
    });
  });
  persistRevision();
  if (ruleOn && requiresFreshApproval) db.prepare('UPDATE quotations SET approval_rule = ? WHERE id = ?').run(['state_head', 'branch_head'].includes(nextRequiredTier) ? nextRequiredTier : null, q.id);
  if (planIn.plan || (Array.isArray(body.payment_plan) && !body.payment_plan.length)) db.prepare('UPDATE quotations SET payment_plan = ? WHERE id = ?').run(planIn.plan ? JSON.stringify(planIn.plan) : null, q.id);
  if (lead.owner_id === req.user.id) applyStandardTerms(q, lead, body, req.user);
  if (!expected.skip) {
    ensureExpectedPriceColumns();
    db.prepare('UPDATE quotations SET expected_price = ?, expected_price_reason = ? WHERE id = ?').run(expected.expected_price, expected.reason, q.id);
  }
  // A revision that needs approval again tells the approvers, like a new request does.
  if (nextApprovalStatus === 'pending') notifyQuotationApprovalRequest(db.prepare('SELECT * FROM quotations WHERE id = ?').get(q.id), lead.owner_id);
  // The Super Admin edited a quotation that was waiting for them (10 Nov 2026, review window "Save changes & approve"):
  // the new version is their decision. It is approved, made ready to send again (draft) and the Sales Engineer is told.
  const wasWaiting = ['pending', 'pending_approval', 'clarification_requested'].includes(q.approval_status);
  if (wasWaiting && (req.user.tier === 'super_admin' || req.user.role === 'admin') && Number(q.created_by) !== Number(req.user.id)) {
    const cur = db.prepare('SELECT * FROM quotations WHERE id = ?').get(q.id);
    const remarks = String(body.change_reason || body.revision_reason || 'Approved with the Super Admin\'s changes').trim().slice(0, 1000);
    db.prepare(`UPDATE quotations SET approval_status = 'approved', approved_by = ?, approved_at = ?, approved_discount_pct = ?, approval_reason = ?,
        status = CASE WHEN status IN ('sent', 'viewed') THEN 'draft' ELSE status END, updated_at = ? WHERE id = ?`).run(req.user.id, now, cur.discount_pct, remarks, now, q.id);
    db.prepare(`INSERT INTO quotation_discount_approvals (quotation_id, version_number, requested_by, requested_by_tier, requested_discount_pct, approved_discount_pct, discount_amount, base_amount, net_amount,
        discount_reason, action, actor_id, actor_name, actor_tier, remarks, created_at, target_approver_tier)
      VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, 'approved', ?, ?, ?, ?, ?, ?)`).run(
      q.id, cur.version_number, q.created_by, Number(q.discount_pct) || 0, cur.discount_pct, cur.discount_amount || 0, cur.gross_amount || 0, cur.net_amount || 0,
      cur.discount_reason, req.user.id, req.user.name, req.user.tier, `Approved with the Super Admin's changes (v${cur.version_number}): ${remarks}`, now, 'super_admin');
    audit(req.user.id, 'quotation_approved_with_changes', 'quotation', q.id, { version: cur.version_number, total_amount: cur.total_amount, remarks });
    try { notifyDecision({ ...db.prepare('SELECT * FROM quotations WHERE id = ?').get(q.id) }, lead, 'approved'); } catch (_) { /* notification optional */ }
  }

  res.json(sanitizeQuotationForUser(db.prepare('SELECT * FROM quotations WHERE id = ?').get(q.id), req.user));
}

// FT-2: the owner declares the standard specification / picks the approved payment-terms template.
router.patch('/:id/standard-terms', requireModulePermission('quotations', 'E'), (req, res) => {
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id);
  if (!q) return res.status(404).json({ error: 'Quotation not found' });
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id);
  if (!quotationVisible(lead, req.user)) return res.status(403).json({ error: 'This quotation is outside your access scope' });
  const input = req.body || {};
  if (input.declared_standard_spec === undefined && input.payment_terms_template_id === undefined) {
    return res.status(400).json({ error: 'Send declared_standard_spec and/or payment_terms_template_id' });
  }
  const err = applyStandardTerms(q, lead, input, req.user);
  if (err) return res.status(err.status).json({ error: err.error });
  const fresh = db.prepare('SELECT * FROM quotations WHERE id = ?').get(q.id);
  res.json({ id: fresh.id, declared_standard_spec: fresh.declared_standard_spec, payment_terms_template_id: fresh.payment_terms_template_id, standard_deal: require('../services/standard-deal').isStandardDeal(fresh) });
});

router.put('/:id', handleQuotationRevisionUpdate);
router.patch('/:id', handleQuotationRevisionUpdate);

// 4 Dec 2026 (owner's testing sheet): a State Head / Branch Head edits the value and sends the revised quotation back to
// the person who sent it (services/quotation-manager-revision.js holds every rule).
router.post('/:id/manager-revision', requireModulePermission('quotations', 'E'), (req, res) => {
  try { res.json(require('../services/quotation-manager-revision').revise(req.user, req.params.id, req.body || {})); }
  catch (e) { if (e.status) return res.status(e.status).json({ error: e.message, ...(e.extra || {}) }); console.error('[quotations] manager revision', e); res.status(500).json({ error: 'Could not save the revision' }); }
});

router.post('/:id/submit-approval', requireModulePermission('quotations', 'E'), (req, res) => {
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id);
  if (!q) return res.status(404).json({ error: 'Quotation not found' });
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id);
  if (!quotationVisible(lead, req.user)) return res.status(403).json({ error: 'This quotation is outside your access scope' });
  if (q.status !== 'draft') return res.status(409).json({ error: 'Only draft quotations can be submitted for approval' });
  if (q.approval_status === 'pending') return res.status(409).json({ error: 'Quotation approval is already pending' });
  const now = Date.now();
  const routing = resolveRequiredApproverTier(q.discount_pct || 0, {
    product_category: q.product_category || (lead ? lead.category : null),
    branch_or_state: lead ? lead.state : req.user.state,
    transaction_type: q.transaction_type || 'machine_quotation',
    creatorTier: req.user.tier,
  });
  const targetTier = q.required_approver_tier || routing.required_approver_tier || 'branch_head';
  db.prepare("UPDATE quotations SET approval_status = 'pending', approval_reason = NULL, required_approver_tier = COALESCE(required_approver_tier, ?), current_approver_tier = COALESCE(current_approver_tier, ?), updated_at = ? WHERE id = ?")
    .run(targetTier, targetTier, now, q.id);
  if (lead.owner_id && lead.owner_id !== req.user.id) notifyQuotationEvent({ ...q, approval_status: 'pending' }, 'approval_required', lead.owner_id);
  notifyQuotationApprovalRequest(q, lead ? lead.owner_id : null);
  res.json(sanitizeQuotationForUser(db.prepare('SELECT * FROM quotations WHERE id = ?').get(q.id), req.user));
});

// Decision notifications go to the enquiry owner and, when different, to the Sales Engineer who created the quotation.
function notifyDecision(qState, lead, kind) {
  const ids = new Set();
  if (lead && lead.owner_id) ids.add(Number(lead.owner_id));
  if (qState.created_by) ids.add(Number(qState.created_by));
  for (const id of ids) { try { notifyQuotationEvent(qState, kind, id); } catch (_) { /* never block the decision */ } }
  // Price negotiation (owner request, 29 Oct 2026): when the quotation carries the customer's asked price and the
  // approver decides, a call to the customer goes on the enquiry owner's My Day in 15 minutes (they can move it).
  if (['approved', 'rejected'].includes(kind) && lead && lead.owner_id && Number(qState.expected_price) > 0) {
    try {
      const label = `Price decision on ${qState.id}: ${kind === 'approved' ? 'approved' : 'not approved'} - call the customer`;
      require('./leads').upsertFollowUpTask(lead.id, lead.owner_id, Date.now() + 15 * 60 * 1000, label, 'Follow-up Call');
    } catch (_) { /* never block the decision */ }
  }
}

const APPROVAL_DECIDER_TIERS = ['super_admin', 'sales_head', 'sales_director', 'state_head', 'branch_head', 'sales_manager', 'service_manager'];
/**
 * Read-only: may `user` decide quotation `q`, and approve it as requested? Uses the same checks, in the same order,
 * as handleDiscountApprovalDecision, so the approval queue never offers a button the server would refuse.
 * Returns { can_decide, can_approve, reason } where reason explains why not.
 */
function approvalEligibility(q, lead, user) {
  const no = (reason) => ({ can_decide: false, can_approve: false, reason });
  if (!q || !lead || !quotationVisible(lead, user)) return no('Outside your access scope');
  if (q.approval_status !== 'pending') return no('Not pending approval');
  // Company approval policy (10 Nov 2026): only the Super Admin decides; others recommend (can_recommend).
  const shRule = require('../services/salesman-discount-rule').ruleDecider(q, user); // 'state_head' / 'branch_head' / null
  if (!shRule && require('../services/approval-policy').centralMode() && user.tier !== 'super_admin' && user.role !== 'admin') {
    return { ...no('Only the Super Admin gives the final approval. Add your recommendation and it goes to the Super Admin.'), can_recommend: true };
  }
  const authInfo = getEffectiveApproverAuthorityPct(user, {
    product_category: q.product_category || lead.category || null,
    branch_or_state: lead.state || user.state,
    transaction_type: q.transaction_type || 'machine_quotation',
  });
  if (shRule) authInfo.max_discount_pct = require('../services/salesman-discount-rule').ruleLimit(shRule); // within that role's own limit, set by the Super Admin
  if (user.role !== 'admin' && !APPROVAL_DECIDER_TIERS.includes(user.tier) && !authInfo.delegated_from) return no('Your role does not approve quotations');
  const matrixAllows = checkModulePermission(user, 'discount_approvals', 'A')
    || (authInfo.delegated_from && checkModulePermission(authInfo.delegated_from, 'discount_approvals', 'A'));
  if (!matrixAllows) return no('Your role is not permitted to approve discounts');
  if (q.created_by != null && Number(q.created_by) === Number(user.id)) return no('You raised this request');
  const requestedPct = Number(q.discount_pct) || 0;
  const value = Number(q.total_amount || q.net_amount || parseFloat(String(q.amount || '').replace(/[^0-9.]/g, '')) || 0);
  let approve = true; let why = null;
  if (user.financial_approval_limit != null && user.role !== 'admin' && user.tier !== 'super_admin' && Number.isFinite(Number(user.financial_approval_limit)) && value > Number(user.financial_approval_limit)) {
    approve = false; why = 'Above your financial approval limit';
  } else if (requestedPct > 0 && requestedPct > authInfo.max_discount_pct && user.role !== 'admin') {
    approve = false; why = `Above your discount authority (${authInfo.max_discount_pct}%)`;
  } else if (q.required_approver_tier === 'super_admin' && user.tier !== 'super_admin' && user.role !== 'admin') {
    approve = false; why = 'Requires Super Admin approval';
  } else if (q.required_approver_tier === 'sales_head' && !['super_admin', 'sales_head', 'sales_director'].includes(user.tier) && user.role !== 'admin' && !authInfo.delegated_from) {
    approve = false; why = 'Requires Sales Head approval';
  }
  return { can_decide: true, can_approve: approve, reason: why, approver_max_discount_pct: authInfo.max_discount_pct };
}

// Unified multi-tier discount approval decision handler (Section 3.3 Step 5)
// Supports: 'approved', 'approve_lower', 'rejected', 'clarification_requested', 'escalated'
// ---- Price requests (28 Nov 2026) --------------------------------------------------------------------------------
// A quotation line's customer price = list unit price less its discount. At each Super Admin decision the asked and
// the decided price of every machine are kept on the quotation (price_decision, JSON) so the salesman's
// "Price requests" list can show "asked Rs X, approved Rs Y" even after the lines were re-priced.
function linePrices(rows) {
  return (rows || []).map((r) => {
    const list = Number(r.unit_price) || 0;
    return { line: r.line_number, name: r.item_name, qty: Number(r.quantity) || 1, list_unit: list, unit: Math.round(list * (1 - (Number(r.discount_pct) || 0) / 100) * 100) / 100, description: r.description || null };
  });
}
function savePriceDecision(quotationId, beforeRows, outcome, note, user) {
  try {
    ensureExpectedPriceColumns();
    const after = db.prepare('SELECT * FROM quotation_items WHERE quotation_id = ? ORDER BY line_number ASC, id ASC').all(quotationId);
    const asked = linePrices(beforeRows || after);
    const decided = ['approved', 'changed'].includes(outcome) ? linePrices(after) : null;
    db.prepare('UPDATE quotations SET price_decision = ? WHERE id = ?').run(JSON.stringify({ outcome, note: note ? String(note).trim() : null, by: user ? user.name : null, at: Date.now(),
      lines: asked.map((a) => ({ ...a, asked_unit: a.unit, approved_unit: decided ? ((decided.find((d) => d.line === a.line) || {}).unit ?? null) : null })) }), quotationId);
  } catch (_) { /* the decision itself never fails on this record */ }
}

function handleDiscountApprovalDecision(req, res) {
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id);
  if (!q) return res.status(404).json({ error: 'Quotation not found' });
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id);
  if (!quotationVisible(lead, req.user)) return res.status(403).json({ error: 'This quotation is outside your access scope' });

  const APPROVER_TIERS = ['super_admin', 'sales_head', 'sales_director', 'state_head', 'branch_head', 'sales_manager', 'service_manager'];
  const authInfo = getEffectiveApproverAuthorityPct(req.user, {
    product_category: q.product_category || (lead ? lead.category : null),
    branch_or_state: lead ? lead.state : req.user.state,
    transaction_type: q.transaction_type || 'machine_quotation',
  });

  const shRule = require('../services/salesman-discount-rule').ruleDecider(q, req.user); // 'state_head' / 'branch_head' / null
  if (shRule) authInfo.max_discount_pct = require('../services/salesman-discount-rule').ruleLimit(shRule); // within that role's own limit (never copied from the other)
  if (req.user.role !== 'admin' && !APPROVER_TIERS.includes(req.user.tier) && !authInfo.delegated_from) {
    return res.status(403).json({ error: 'Only an authorized manager or administrator can approve quotations' });
  }
  // Editable permission matrix: the approver's role must hold Approve on discount_approvals. A
  // delegate acts on the delegator's authority, so the delegator's row is what counts.
  const matrixAllowsApproval = checkModulePermission(req.user, 'discount_approvals', 'A')
    || (authInfo.delegated_from && checkModulePermission(authInfo.delegated_from, 'discount_approvals', 'A'));
  if (!matrixAllowsApproval) {
    return res.status(403).json({ error: 'Your role tier is not permitted to perform this action', module: 'discount_approvals' });
  }

  const body = req.body || {};
  const action = body.action || body.status;
  const reason = body.reason || body.remarks || body.comments || null;
  const allowedActions = ['approved', 'approve_lower', 'rejected', 'clarification_requested', 'escalated'];
  if (!allowedActions.includes(action)) {
    return res.status(400).json({ error: 'action/status must be one of: ' + allowedActions.join(', ') });
  }
  if (['rejected', 'clarification_requested'].includes(action) && (!reason || !String(reason).trim())) {
    return res.status(400).json({ error: `A reason/remarks is required when ${action === 'rejected' ? 'rejecting' : 'requesting clarification on'} a quotation` });
  }
  if (requiresSuperAdminApprovalReason(action, q.required_approver_tier, reason)) {
    return res.status(400).json({ error: 'A reason is required when approving a quotation routed to Super Admin' });
  }
  if (q.approval_status !== 'pending') {
    return res.status(409).json({ error: 'Quotation is not pending approval' });
  }
  // Owner setting "discount approvals go to the Super Admin" (26 Oct 2026): such a request is decided by the Super
  // Admin only, not by a manager whose own percentage limit happens to cover it.
  // Company approval policy (10 Nov 2026, services/approval-policy.js): every decision on any pending quotation,
  // whatever tier it was first routed to, is the Super Admin's; managers add a recommendation instead.
  if (['approved', 'approve_lower', 'rejected', 'clarification_requested', 'escalated'].includes(action)
    && require('../services/approval-policy').centralMode() && !shRule
    && req.user.tier !== 'super_admin' && req.user.role !== 'admin') {
    return res.status(403).json({ error: require('../services/approval-policy').DENY_MESSAGE, code: 'SUPER_ADMIN_APPROVAL' });
  }

  // Section 7: Self-approval prevention — nobody decides their own approval request (23 Oct 2026: no exemption for
  // Super Admin and none for zero-discount routings such as margin-floor approvals; the owner raises quotations
  // from an everyday account and another authorised approver decides).
  const requestedPct = Number(q.discount_pct) || 0;
  if (q.created_by != null && Number(q.created_by) === Number(req.user.id)) {
    return res.status(403).json({ error: 'Self-approval of your own discount request is not permitted. It must be approved by a higher authority.', code: 'SELF_APPROVAL' });
  }

  const quoteMonetaryValue = Number(q.total_amount || q.net_amount || parseFloat(String(q.amount || '').replace(/[^0-9.]/g, '')) || 0);
  if (['approved', 'approve_lower'].includes(action) && req.user.financial_approval_limit != null && req.user.role !== 'admin' && req.user.tier !== 'super_admin') {
    const finLimit = Number(req.user.financial_approval_limit);
    if (Number.isFinite(finLimit) && quoteMonetaryValue > finLimit) {
      return res.status(403).json({
        error: `Quotation value (${quoteMonetaryValue}) exceeds your financial approval limit (${finLimit}). Please escalate to a higher authority.`,
        code: 'EXCEEDS_FINANCIAL_APPROVAL_LIMIT',
        financial_approval_limit: finLimit,
        quotation_value: quoteMonetaryValue,
      });
    }
  }

  const now = Date.now();
  const ver = Number(q.version_number) || 1;

  if (action === 'escalated') {
    // Manual and automatic escalation follow the same configured discount-policy links.
    let nextTier = require('../services/approval-sla').nextConfiguredApproverTier(q.current_approver_tier || req.user.tier, lead, q);
    if (!nextTier || nextTier === (q.current_approver_tier || req.user.tier)) {
      return res.status(409).json({ error: 'No higher approver is configured for this request. Ask the Super Admin to review the discount approval policies.', code: 'NO_CONFIGURED_ESCALATION' });
    }

    db.prepare('UPDATE quotations SET current_approver_tier = ?, approval_reason = ?, updated_at = ? WHERE id = ?')
      .run(nextTier, reason ? String(reason).trim() : `Escalated to ${nextTier}`, now, q.id);
    // 3 Dec 2026 (Branch Head spec: "escalates unresolved matters to the State Head or other configured higher
    // authority"): a request waiting for the Branch Head moves to the State Head under the State Head's own limit, or to
    // the Super Admin above it / when the state has no State Head.
    if (q.approval_rule === 'branch_head') {
      const sdrE = require('../services/salesman-discount-rule');
      const heads = sdrE.stateHeadsFor(lead);
      const toSh = heads.length > 0 && requestedPct <= sdrE.stateHeadLimit() + 1e-9;
      const tierTo = toSh ? 'state_head' : 'super_admin';
      db.prepare('UPDATE quotations SET approval_rule = ?, required_approver_tier = ?, current_approver_tier = ? WHERE id = ?').run(toSh ? 'state_head' : null, tierTo, tierTo, q.id);
      nextTier = tierTo;
      try {
        const { insertNotification } = require('./notifications');
        const to = toSh ? heads.map((h) => h.id) : db.prepare("SELECT id FROM users WHERE tier = 'super_admin' AND is_active = 1").all().map((u) => u.id);
        to.forEach((uid) => insertNotification('quotation_approval_requested', 0, { entity_id: `${q.id}:esc:${now}:${uid}`, lead_id: q.lead_id, user_id: uid, due_at: null,
          title: `Escalated by the Branch Head: ${q.id}`, message: `${req.user.name || 'The Branch Head'} escalated ${lead ? lead.name : 'a quotation'} (${requestedPct}% discount)${reason ? `: ${String(reason).trim().slice(0, 200)}` : ''}.` }));
      } catch (_) { /* best effort */ }
    }

    db.prepare(`
      INSERT INTO quotation_discount_approvals (
        quotation_id, version_number, requested_by, requested_by_tier,
        requested_discount_pct, discount_amount, base_amount, net_amount,
        discount_reason, action, actor_id, actor_name, actor_tier,
        escalated_to_tier, remarks, created_at, target_approver_tier
      ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, 'escalated', ?, ?, ?, ?, ?, ?, ?)
    `).run(
      q.id, ver, q.created_by,
      requestedPct, q.discount_amount || 0, q.gross_amount || 0, q.net_amount || 0,
      q.discount_reason, req.user.id, req.user.name, req.user.tier,
      nextTier, reason ? String(reason).trim() : `Escalated to ${nextTier}`, now, nextTier
    );

    audit(req.user.id, 'quotation_discount_escalated', 'quotation', q.id, {
      from_tier: req.user.tier,
      escalated_to_tier: nextTier,
      requested_discount_pct: requestedPct,
      remarks: reason,
    });
    return res.json(sanitizeQuotationForUser(db.prepare('SELECT * FROM quotations WHERE id = ?').get(q.id), req.user));
  }

  if (action === 'approve_lower') {
    // 28 Nov 2026: the Super Admin may set the approved price of each machine (unit price before GST, by line number):
    // at least the customer's asked price, at most the list price. Lines left out keep the customer's price.
    let perLinePct = null; const customUnit = {};
    if (body.approved_unit_prices && typeof body.approved_unit_prices === 'object') {
      const rowsNow = db.prepare('SELECT * FROM quotation_items WHERE quotation_id = ? ORDER BY line_number ASC, id ASC').all(q.id);
      if (!rowsNow.length) return res.status(400).json({ error: 'This quotation has no machine lines to price.' });
      perLinePct = {};
      // A custom machine (no active price-list entry) has no list price: the Super Admin sets its price, higher or lower.
      const inList = (r) => !!(r.product_code && db.prepare('SELECT 1 FROM product_price_list WHERE product_code = ? AND is_active = 1').get(r.product_code));
      for (const r of rowsNow) {
        if (!inList(r)) {
          const raw = body.approved_unit_prices[String(r.line_number)];
          const cur = (Number(r.unit_price) || 0) * (1 - (Number(r.discount_pct) || 0) / 100);
          const price = raw === undefined || raw === null || String(raw).trim() === '' ? cur : Number(raw);
          if (!(price > 0)) return res.status(400).json({ error: `Enter the approved price for ${r.item_name}.` });
          customUnit[r.line_number] = price; perLinePct[r.line_number] = 0; continue;
        }
        const list = Number(r.unit_price) || 0;
        const asked = list * (1 - (Number(r.discount_pct) || 0) / 100);
        const raw = body.approved_unit_prices[String(r.line_number)];
        const price = raw === undefined || raw === null || String(raw).trim() === '' ? asked : Number(raw);
        if (!(price > 0)) return res.status(400).json({ error: `Enter the approved price for ${r.item_name}.` });
        if (price > list + 0.5) return res.status(400).json({ error: `${r.item_name}: the approved price cannot be above the list price (${list}).` });
        if (price < asked - 0.5) return res.status(400).json({ error: `${r.item_name}: the approved price cannot be below the customer's price (${Math.round(asked)}).` });
        perLinePct[r.line_number] = list > 0 ? Math.max(0, ((list - price) / list) * 100) : 0;
      }
      const unitOfRow = (r) => (customUnit[r.line_number] != null ? customUnit[r.line_number] : Number(r.unit_price) || 0);
      const gross = rowsNow.reduce((a, r) => a + unitOfRow(r) * (Number(r.quantity) || 1), 0);
      const net = rowsNow.reduce((a, r) => a + unitOfRow(r) * (Number(r.quantity) || 1) * (1 - perLinePct[r.line_number] / 100), 0);
      body.approved_discount_pct = Math.min(requestedPct, gross > 0 ? ((gross - net) / gross) * 100 : 0);
    }
    const lowerPct = parseFloat(body.approved_discount_pct);
    if (!Number.isFinite(lowerPct) || lowerPct < 0 || lowerPct > requestedPct) {
      return res.status(400).json({ error: 'approved_discount_pct must be a valid percentage between 0 and the requested discount %' });
    }
    if (lowerPct > authInfo.max_discount_pct && req.user.role !== 'admin') {
      return res.status(403).json({
        error: `Your discount approval authority (${authInfo.max_discount_pct}%) cannot approve ${lowerPct}%. Please escalate to a higher authority.`,
        approver_max_discount_pct: authInfo.max_discount_pct,
      });
    }

    const existingRows = db.prepare('SELECT * FROM quotation_items WHERE quotation_id = ? ORDER BY line_number ASC, id ASC').all(q.id);
    const itemsForRecalc = existingRows.length > 1 || (perLinePct && Object.keys(customUnit).length)
      ? existingRows.map((r) => ({ ...r, ...(customUnit[r.line_number] != null ? { unit_price: customUnit[r.line_number] } : {}), discount_pct: perLinePct ? perLinePct[r.line_number] : lowerPct }))
      : null;

    const recalc = calculateQuotationCommercials({
      item: q.item,
      product_code: q.product_code,
      product_category: q.product_category,
      transaction_type: q.transaction_type,
      base_selling_price: q.base_selling_price || q.amount,
      quantity: q.quantity || 1,
      discount_pct: lowerPct,
      gst_pct: q.gst_pct ?? 18,
      amount: q.amount,
      items: itemsForRecalc,
    });

    // D4 B1: the version the Sales Engineer submitted (requested discount) is archived unchanged,
    // exactly as the revise flow archives a superseded version; the approved price is a new version.
    const newVersion = db.transaction(() => {
      const nextVer = archiveQuotationVersion(q, {
        reason: `Superseded by approval at ${lowerPct}% (requested ${requestedPct}%)`,
        previousItems: existingRows,
        actorId: req.user.id,
        now,
      });
      db.prepare(`
        UPDATE quotations SET
          discount_pct = ?, discount_amount = ?, approved_discount_pct = ?,
          net_amount = ?, gst_amount = ?, total_amount = ?, amount = ?,
          margin_pct = ?, approval_status = 'approved', approval_reason = ?,
          approved_by = ?, approved_at = ?, version_number = ?, updated_at = ?
        WHERE id = ?
      `).run(
        recalc.discount_pct, recalc.discount_amount, recalc.discount_pct,
        recalc.net_amount, recalc.gst_amount, recalc.total_amount, String(recalc.total_amount),
        recalc.margin_pct, reason ? String(reason).trim() : `Approved with revised lower discount of ${lowerPct}%`,
        req.user.id, now, nextVer, now, q.id
      );
      saveQuotationItems(q.id, recalc.items, existingRows.map((r) => (r.price_list_item_id !== undefined ? r.price_list_item_id : null)));
      return nextVer;
    })();

    db.prepare(`
      INSERT INTO quotation_discount_approvals (
        quotation_id, version_number, requested_by, requested_by_tier,
        requested_discount_pct, approved_discount_pct, discount_amount, base_amount, net_amount,
        discount_reason, action, actor_id, actor_name, actor_tier, remarks, created_at, target_approver_tier
      ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, 'approve_lower', ?, ?, ?, ?, ?, ?)
    `).run(
      q.id, newVersion, q.created_by,
      requestedPct, lowerPct, recalc.discount_amount, recalc.gross_amount, recalc.net_amount,
      q.discount_reason, req.user.id, req.user.name, req.user.tier,
      reason ? String(reason).trim() : `Approved lower discount: ${lowerPct}% (requested ${requestedPct}%)`, now,
      q.current_approver_tier || q.required_approver_tier || req.user.tier
    );

    audit(req.user.id, 'quotation_approved_lower_discount', 'quotation', q.id, {
      requested_discount_pct: requestedPct,
      approved_discount_pct: lowerPct,
      remarks: reason ? String(reason).trim() : `Approved with revised lower discount of ${lowerPct}%`,
      previous_version: ver,
      new_version: newVersion,
      new_net_amount: recalc.net_amount,
      new_total_amount: recalc.total_amount,
      delegated_from: authInfo.delegated_from ? authInfo.delegated_from.id : null,
    });
    savePriceDecision(q.id, existingRows, 'changed', reason, req.user);
    notifyDecision({ ...q, approval_status: 'approved' }, lead, 'approved');
    return res.json(sanitizeQuotationForUser(db.prepare('SELECT * FROM quotations WHERE id = ?').get(q.id), req.user));
  }

  if (action === 'approved') {
    if (requestedPct > 0 && requestedPct > authInfo.max_discount_pct && req.user.role !== 'admin') {
      return res.status(403).json({
        error: `Requested discount (${requestedPct}%) exceeds your approval authority (${authInfo.max_discount_pct}%). Please escalate or approve a lower discount percentage.`,
        code: 'EXCEEDS_APPROVER_LIMIT',
        approver_max_discount_pct: authInfo.max_discount_pct,
        required_approver_tier: q.required_approver_tier,
      });
    }
    if (q.required_approver_tier === 'super_admin' && req.user.tier !== 'super_admin' && req.user.role !== 'admin') {
      return res.status(403).json({
        error: 'This quotation requires Super Admin approval (e.g., floor price or margin override).',
        code: 'EXCEEDS_APPROVER_LIMIT',
        required_approver_tier: 'super_admin',
      });
    }
    if (q.required_approver_tier === 'sales_head' && !['super_admin', 'sales_head', 'sales_director'].includes(req.user.tier) && req.user.role !== 'admin' && !authInfo.delegated_from) {
      return res.status(403).json({
        error: 'This high-value quotation requires Sales Head or Super Admin approval.',
        code: 'EXCEEDS_APPROVER_LIMIT',
        required_approver_tier: 'sales_head',
      });
    }
    // Spec 2.1: approval limits are overridden only with a mandatory reason and an audit trail - an approval above the
    // approver's own configured authority, or an exception that needs Super Admin (floor price / margin).
    const isOverride = (requestedPct > 0 && requestedPct > authInfo.max_discount_pct) || q.required_approver_tier === 'super_admin';
    if (isOverride && String(reason || '').trim().length < 5) {
      return res.status(400).json({
        error: 'This approval overrides the configured limits. Give the reason (at least 5 characters); it is kept in the audit log.',
        code: 'OVERRIDE_REASON_REQUIRED',
      });
    }
    if (isOverride) {
      audit(req.user.id, 'approval_limit_override', 'quotation', q.id, {
        requested_discount_pct: requestedPct, approver_max_discount_pct: authInfo.max_discount_pct,
        required_approver_tier: q.required_approver_tier || null, reason: String(reason).trim(),
      });
    }
    db.prepare(`
      UPDATE quotations SET
        approval_status = 'approved',
        approved_discount_pct = COALESCE(discount_pct, 0),
        approval_reason = ?,
        approved_by = ?,
        approved_at = ?,
        updated_at = ?
      WHERE id = ?
    `).run(reason ? String(reason).trim() : null, req.user.id, now, now, q.id);

    db.prepare(`
      INSERT INTO quotation_discount_approvals (
        quotation_id, version_number, requested_by, requested_by_tier,
        requested_discount_pct, approved_discount_pct, discount_amount, base_amount, net_amount,
        discount_reason, action, actor_id, actor_name, actor_tier, remarks, created_at, target_approver_tier
      ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, 'approved', ?, ?, ?, ?, ?, ?)
    `).run(
      q.id, ver, q.created_by,
      requestedPct, requestedPct, q.discount_amount || 0, q.gross_amount || 0, q.net_amount || 0,
      q.discount_reason, req.user.id, req.user.name, req.user.tier,
      reason ? String(reason).trim() : 'Approved as requested', now,
      q.current_approver_tier || q.required_approver_tier || req.user.tier
    );

    savePriceDecision(q.id, null, 'approved', reason, req.user);
    audit(req.user.id, 'quotation_approved', 'quotation', q.id, {
      approved_discount_pct: requestedPct,
      remarks: reason || null,
      delegated_from: authInfo.delegated_from ? authInfo.delegated_from.id : null,
    });
    notifyDecision({ ...q, approval_status: 'approved' }, lead, 'approved');
    return res.json(sanitizeQuotationForUser(db.prepare('SELECT * FROM quotations WHERE id = ?').get(q.id), req.user));
  }

  // 'rejected' or 'clarification_requested'
  if (action === 'rejected' || action === 'clarification_requested') savePriceDecision(q.id, null, action === 'rejected' ? 'rejected' : 'sent_back', reason, req.user);
  db.prepare('UPDATE quotations SET approval_status = ?, approval_reason = ?, updated_at = ? WHERE id = ?')
    .run(action, String(reason).trim(), now, q.id);

  db.prepare(`
    INSERT INTO quotation_discount_approvals (
      quotation_id, version_number, requested_by, requested_by_tier,
      requested_discount_pct, discount_amount, base_amount, net_amount,
      discount_reason, action, actor_id, actor_name, actor_tier, remarks, created_at, target_approver_tier
    ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    q.id, ver, q.created_by,
    requestedPct, q.discount_amount || 0, q.gross_amount || 0, q.net_amount || 0,
    q.discount_reason, action, req.user.id, req.user.name, req.user.tier, String(reason).trim(), now,
    q.current_approver_tier || q.required_approver_tier || req.user.tier
  );

  audit(req.user.id, `quotation_${action}`, 'quotation', q.id, { reason: String(reason).trim(), requested_discount_pct: requestedPct });
  notifyDecision({ ...q, approval_status: action, approval_reason: reason }, lead, action === 'rejected' ? 'rejected' : action === 'clarification_requested' ? 'clarification_requested' : 'approval_required');
  return res.json(sanitizeQuotationForUser(db.prepare('SELECT * FROM quotations WHERE id = ?').get(q.id), req.user));
}

router.patch('/:id/approval', handleDiscountApprovalDecision);
router.post('/:id/discount-decision', handleDiscountApprovalDecision);

// POST /api/quotations/:id/resubmit { note } (10 Nov 2026): the Super Admin sent the quotation back for changes
// (approval_status 'clarification_requested'); the Sales Engineer answers and sends it back for the decision without
// changing it. (A changed price goes through the normal revision, which also returns it for approval.)
router.post('/:id/resubmit', requireModulePermission('quotations', 'E'), (req, res) => {
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id);
  if (!q) return res.status(404).json({ error: 'Quotation not found' });
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id);
  if (!lead || !quotationVisible(lead, req.user)) return res.status(403).json({ error: 'This quotation is outside your access scope' });
  const mine = [q.created_by, lead.owner_id].map(Number).includes(Number(req.user.id));
  if (!mine && req.user.tier !== 'super_admin' && req.user.role !== 'admin') return res.status(403).json({ error: 'Only the salesperson of this quotation can resubmit it.' });
  if (q.approval_status !== 'clarification_requested') return res.status(409).json({ error: 'This quotation was not sent back for changes.' });
  const note = String((req.body || {}).note || '').trim().slice(0, 1000);
  if (note.length < 5) return res.status(400).json({ error: 'Write your answer for the Super Admin (at least a few words).' });
  const now = Date.now();
  const target = q.required_approver_tier || 'super_admin';
  db.prepare("UPDATE quotations SET approval_status = 'pending', current_approver_tier = ?, updated_at = ? WHERE id = ?").run(target, now, q.id);
  db.prepare(`INSERT INTO quotation_discount_approvals (quotation_id, version_number, requested_by, requested_by_tier, requested_discount_pct, discount_amount, base_amount, net_amount,
      discount_reason, action, actor_id, actor_name, actor_tier, escalated_to_tier, remarks, created_at, target_approver_tier)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'resubmitted', ?, ?, ?, ?, ?, ?, ?)`).run(
    q.id, Number(q.version_number) || 1, q.created_by || req.user.id, req.user.tier, Number(q.discount_pct) || 0, q.discount_amount || 0, q.gross_amount || 0, q.net_amount || 0,
    q.discount_reason, req.user.id, req.user.name, req.user.tier, target, `Answer to the Super Admin: ${note}`, now, target);
  audit(req.user.id, 'quotation_resubmitted', 'quotation', q.id, { note });
  try { notifyQuotationApprovalRequest(db.prepare('SELECT * FROM quotations WHERE id = ?').get(q.id), lead.owner_id); } catch (_) { /* notification optional */ }
  res.json(sanitizeQuotationForUser(db.prepare('SELECT * FROM quotations WHERE id = ?').get(q.id), req.user));
});

router.get('/:id/approval-history', requireModulePermission('quotations', 'V'), requireModulePermission('discount_approvals', 'V'), (req, res) => {
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id);
  if (!q) return res.status(404).json({ error: 'Quotation not found' });
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id);
  if (!quotationVisible(lead, req.user)) return res.status(403).json({ error: 'This quotation is outside your access scope' });
  const rows = db.prepare('SELECT * FROM quotation_discount_approvals WHERE quotation_id = ? ORDER BY created_at ASC').all(q.id);
  res.json(rows);
});

router.get('/:id/revisions', requireModulePermission('quotations', 'V'), (req, res) => {
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id);
  if (!q) return res.status(404).json({ error: 'Quotation not found' });
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id);
  if (!quotationVisible(lead, req.user)) return res.status(403).json({ error: 'This quotation is outside your access scope' });
  const rows = db.prepare('SELECT * FROM quotation_revisions WHERE quotation_id = ? ORDER BY version_number DESC').all(q.id);
  res.json(rows.map((revision) => sanitizeRevisionForUser(revision, req.user)));
});

// Records the customer's response (Accepted / Rejected / ...) - the logic of
// POST /:id/customer-response, callable without HTTP. Returns { status, body }.
function recordCustomerResponse({ quotationId, body, user }) {
  const reply = makeReply();
  (() => {
  ensureExpectedPriceColumns();
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(quotationId);
  if (!q) return reply.status(404).json({ error: 'Quotation not found' });
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id);
  if (!quotationVisible(lead, user)) return reply.status(403).json({ error: 'This quotation is outside your access scope' });
  const {
    outcome,
    notes,
    channel,
    counter_offer_amount,
    negotiation_notes,
    next_followup_at,
    loss_reason,
    competitor_name,
    competitor_price,
    loss_notes,
  } = body || {};

  const outcomes = ['Accepted', 'Accepted subject to clarification', 'Revision requested', 'Negotiation required', 'Decision pending', 'Rejected', 'Requested changes', 'Requested callback', 'Other'];
  if (!outcomes.includes(outcome)) return reply.status(400).json({ error: 'outcome must be one of: ' + outcomes.join(', ') });

  if (outcome === 'Rejected') {
    if (!loss_reason) {
      return reply.status(400).json({ error: 'loss_reason is required when quotation is rejected' });
    }
    if (!ALLOWED_LOSS_REASONS.includes(loss_reason)) {
      return reply.status(400).json({ error: 'loss_reason must be one of: ' + ALLOWED_LOSS_REASONS.join(', ') });
    }
  }

  // Acceptance is gated like share/send/portal: terms that are not approved cannot be accepted.
  // Other outcomes (changes requested, callback, rejected) are still recorded.
  if (outcome === 'Accepted') {
    const acceptBlock = customerFacingBlockReason(q, 'share');
    if (acceptBlock) return reply.status(409).json({ error: acceptBlock });
  }

  const now = Date.now();
  const terminalStatus = outcome === 'Accepted' ? 'accepted' : outcome === 'Rejected' ? 'rejected' : (q.status === 'accepted' ? 'sent' : null);

  let followupTs = null;
  if (next_followup_at) {
    const parsed = new Date(next_followup_at).getTime();
    if (Number.isFinite(parsed)) followupTs = parsed;
  }

  db.prepare(`UPDATE quotations SET
    customer_response = ?,
    customer_response_at = ?,
    status = COALESCE(?, status),
    negotiation_notes = ?,
    counter_offer_amount = ?,
    loss_reason = ?,
    competitor_name = ?,
    competitor_price = ?,
    loss_notes = ?,
    next_followup_at = COALESCE(?, next_followup_at),
    accepted_revision = CASE WHEN ? = 'Accepted' THEN ? ELSE NULL END,
    acceptance_contact = CASE WHEN ? = 'Accepted' THEN ? ELSE NULL END,
    acceptance_remarks = CASE WHEN ? = 'Accepted' THEN ? ELSE NULL END,
    updated_at = ?
    WHERE id = ?`).run(
      outcome,
      now,
      terminalStatus,
      negotiation_notes !== undefined ? (negotiation_notes ? String(negotiation_notes).trim() : null) : q.negotiation_notes,
      counter_offer_amount !== undefined ? (counter_offer_amount ? String(counter_offer_amount).trim() : null) : q.counter_offer_amount,
      loss_reason !== undefined ? (loss_reason ? String(loss_reason).trim() : null) : q.loss_reason,
      competitor_name !== undefined ? (competitor_name ? String(competitor_name).trim() : null) : q.competitor_name,
      competitor_price !== undefined ? (competitor_price ? String(competitor_price).trim() : null) : q.competitor_price,
      loss_notes !== undefined ? (loss_notes ? String(loss_notes).trim() : null) : q.loss_notes,
      followupTs,
      outcome,
      outcome === 'Accepted' ? (Number(q.version_number) || 1) : null,
      outcome,
      outcome === 'Accepted' ? String((body || {}).acceptance_contact || '').trim().slice(0, 160) || null : null,
      outcome,
      outcome === 'Accepted' ? String((body || {}).acceptance_remarks || notes || '').trim().slice(0, 1000) || null : null,
      now,
      q.id
    );

  recordLeadActivity({
    leadId: q.lead_id,
    eventType: 'customer_responded',
    userId: user.id,
    channel: channel || 'Quotation',
    notes: notes || negotiation_notes || loss_notes || outcome,
    metadata: {
      quotation_id: q.id,
      outcome,
      accepted_revision: outcome === 'Accepted' ? Number(q.version_number) || 1 : null,
      acceptance_contact: outcome === 'Accepted' ? String((body || {}).acceptance_contact || '').trim().slice(0, 160) || null : null,
      counter_offer_amount: counter_offer_amount || null,
      negotiation_notes: negotiation_notes || null,
      loss_reason: loss_reason || null,
      competitor_name: competitor_name || null,
      competitor_price: competitor_price || null,
      next_followup_at: followupTs || null,
    },
  });

  audit(user.id, 'quotation_customer_response', 'quotation', q.id, {
    outcome,
    accepted_revision: outcome === 'Accepted' ? Number(q.version_number) || 1 : null,
    acceptance_contact: outcome === 'Accepted' ? String((body || {}).acceptance_contact || '').trim().slice(0, 160) || null : null,
    acceptance_remarks: outcome === 'Accepted' ? String((body || {}).acceptance_remarks || notes || '').trim().slice(0, 1000) || null : null,
    channel: channel || 'Quotation',
    counter_offer_amount: counter_offer_amount || null,
    loss_reason: loss_reason || null,
    competitor_name: competitor_name || null,
    competitor_price: competitor_price || null,
    next_followup_at: followupTs || null,
  });

  if (lead.owner_id) notifyQuotationEvent({ ...q, customer_response: outcome }, 'customer_response', lead.owner_id);
  reply.json(db.prepare('SELECT * FROM quotations WHERE id = ?').get(q.id));
})();
  return reply.result();
}

router.post('/:id/customer-response', requireModulePermission('quotations', 'E'), (req, res) => {
  const r = recordCustomerResponse({ quotationId: req.params.id, body: req.body, user: req.user });
  if (r.status < 300) { try { require('../services/sales-opportunity-workflow').customerResponseSaved(req.user, req.params.id, req.body && (req.body.outcome || req.body.response)); } catch (e) { if (e.status) return res.status(e.status).json({ error: e.message, code: e.code }); console.error('[sales workflow] response link failed', e.message); } }
  res.status(r.status).json(r.body);
});

// Structured status tracking (spec: Draft/Sent/Viewed/Follow-up/Accepted/Rejected/Expired/Won —
// "Follow-up" isn't a status here, it's driven by next_followup_at instead, same "due" pattern
// as a lead callback). Win keeps its own dedicated endpoint below since it also creates an order.
const QUOTE_STATUSES = ['draft', 'sent', 'viewed', 'accepted', 'rejected', 'expired'];
router.patch('/:id/status', requireModulePermission('quotations', 'E'), (req, res) => {
  ensureExpectedPriceColumns();
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id);
  if (!q) return res.status(404).json({ error: 'Quotation not found' });
  if (!quotationVisible(db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id), req.user)) {
    return res.status(403).json({ error: 'This quotation is outside your access scope' });
  }
  if (q.status === 'won') return res.status(409).json({ error: 'This quotation is already won and cannot change status' });
  if (['pending', 'rejected', 'clarification_requested'].includes(q.approval_status) && req.body.status === 'sent') {
    return res.status(409).json({ error: `Quotation approval status is ${q.approval_status} and cannot be marked sent` });
  }
  const { status, next_followup_at } = req.body;
  if (status !== undefined && !QUOTE_STATUSES.includes(status)) {
    return res.status(400).json({ error: 'status must be one of: ' + QUOTE_STATUSES.join(', ') });
  }
  // Same gate as the Customer Response route: terms that are not approved cannot be accepted.
  if (status === 'accepted' && q.status !== 'accepted') {
    const acceptBlock = customerFacingBlockReason(q, 'share');
    if (acceptBlock) return res.status(409).json({ error: acceptBlock });
  }
  const nextFollowupTs = next_followup_at ? new Date(next_followup_at).getTime() : (next_followup_at === null ? null : q.next_followup_at);
  const now = Date.now();
  db.prepare('UPDATE quotations SET status = COALESCE(?, status), next_followup_at = ?, customer_response = CASE WHEN ? IN (\'accepted\',\'rejected\') THEN ? ELSE customer_response END, customer_response_at = CASE WHEN ? IN (\'accepted\',\'rejected\') THEN ? ELSE customer_response_at END, accepted_revision = CASE WHEN ? = \'accepted\' THEN COALESCE(accepted_revision, version_number) ELSE accepted_revision END, updated_at = ? WHERE id = ?')
    .run(status || null, nextFollowupTs, status || '', status === 'accepted' ? 'Accepted' : status === 'rejected' ? 'Rejected' : null, status || '', status === 'accepted' || status === 'rejected' ? now : null, status || '', now, q.id);
  // Only a genuine status transition is audited — resaving next_followup_at alone isn't a new event.
  if (status && status !== q.status) audit(req.user.id, 'quotation_status_changed', 'quotation', q.id, { previous_status: q.status, new_status: status });
  if (status && status !== q.status && ['accepted', 'rejected'].includes(status)) {
    recordLeadActivity({ leadId: q.lead_id, eventType: 'customer_responded', userId: req.user.id, channel: 'Quotation', notes: status === 'accepted' ? 'Quotation accepted' : 'Quotation rejected', metadata: { quotation_id: q.id, outcome: status } });
    const responseLead = db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id);
    if (responseLead && responseLead.owner_id) notifyQuotationEvent({ ...q, customer_response: status }, 'customer_response', responseLead.owner_id);
  }
  if (status && status !== q.status && ['accepted', 'rejected'].includes(status)) { try { require('../services/sales-opportunity-workflow').customerResponseSaved(req.user, q.id, status); } catch (e) { if (e.status) return res.status(e.status).json({ error: e.message, code: e.code }); console.error('[sales workflow] status link failed', e.message); } }
  res.json(db.prepare('SELECT * FROM quotations WHERE id = ?').get(q.id));
});

// Mark won -> creates an order (stage 6). Idempotent: found during the CRM-wide audit that
// calling this twice created two `orders` rows for the same quotation (no guard existed) and
// double-awarded reward points. orders.quote_id also carries a UNIQUE index (db/schema.sql) as
// a second, DB-level line of defense against the same race.
// Accepts both standard JSON bodies and multipart/form-data for optional PO document upload.
// Converts an accepted quotation into an order - the logic of POST /:id/win (after the optional
// PO upload), callable without HTTP. Returns { status, body }.
function convertQuotationToOrder({ quotationId, body, user, file, files }) {
  const reply = makeReply();
  (() => {
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(quotationId);
  if (!q) return reply.status(404).json({ error: 'Quotation not found' });
  if (!quotationVisible(db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id), user)) {
    return reply.status(403).json({ error: 'This quotation is outside your access scope' });
  }
  // Same approval gate as share/send/portal: no order from terms that are not approved.
  const convertBlock = customerFacingBlockReason(q, 'share');
  if (convertBlock) return reply.status(409).json({ error: convertBlock });
  if (!['accepted', 'won'].includes(q.status)) return reply.status(409).json({ error: 'Only an accepted quotation can create an order' });
  if (q.status === 'accepted' && q.accepted_revision != null && Number(q.accepted_revision) !== (Number(q.version_number) || 1)) {
    return reply.status(409).json({ error: `Customer acceptance is for quotation revision ${q.accepted_revision}; revision ${q.version_number || 1} needs customer acceptance before an order can be created.`, code: 'ACCEPTED_REVISION_MISMATCH' });
  }

  const existingOrder = db.prepare('SELECT id FROM orders WHERE quote_id = ?').get(q.id);

  const poNumber = body?.customer_po_number ? String(body.customer_po_number).trim() : null;
  const rawPoDate = body?.customer_po_date;
  const poDate = rawPoDate ? (Number.isFinite(Number(rawPoDate)) ? Number(rawPoDate) : new Date(rawPoDate).getTime()) : null;
  const quotePlanText = (() => { try { const s = require('../services/salesman-discount-rule'); s.ensureColumns(); return s.planText(s.planOf(db.prepare('SELECT payment_plan FROM quotations WHERE id = ?').get(quotationId))); } catch (_) { return ''; } })();
  const paymentTerms = body?.payment_terms ? String(body.payment_terms).trim() : (quotePlanText || null);
  const rawDeliveryDate = body?.agreed_delivery_date;
  const deliveryDate = rawDeliveryDate ? (Number.isFinite(Number(rawDeliveryDate)) ? Number(rawDeliveryDate) : new Date(rawDeliveryDate).getTime()) : null;
  const uploadedFile = file || (files && files[0]);
  const poFilePath = uploadedFile ? uploadedFile.filename : null;

  if (q.status === 'won' || existingOrder) {
    const existingOid = existingOrder ? existingOrder.id : null;
    if (existingOid && (poNumber || (poDate && Number.isFinite(poDate)) || poFilePath || paymentTerms || (deliveryDate && Number.isFinite(deliveryDate)))) {
      db.prepare(`UPDATE orders SET
        customer_po_number = COALESCE(?, customer_po_number),
        customer_po_date = COALESCE(?, customer_po_date),
        customer_po_file = COALESCE(?, customer_po_file),
        payment_terms = COALESCE(?, payment_terms),
        agreed_delivery_date = COALESCE(?, agreed_delivery_date),
        updated_at = ?
        WHERE id = ?`).run(
          poNumber,
          poDate && Number.isFinite(poDate) ? poDate : null,
          poFilePath,
          paymentTerms,
          deliveryDate && Number.isFinite(deliveryDate) ? deliveryDate : null,
          Date.now(),
          existingOid
        );
    }
    return reply.status(200).json({ order_id: existingOid, already_exists: true });
  }

  db.prepare("UPDATE quotations SET status = 'won' WHERE id = ?").run(q.id);
  { const wl = db.prepare('SELECT id, status FROM leads WHERE id = ?').get(q.lead_id); // D2 (18 Dec 2026): every stage change is audited
    if (wl && wl.status !== 'won') require('./leads').auditStage(user, wl, 'won', `Order confirmed from quotation ${q.id}`, 'order'); }
  db.prepare("UPDATE leads SET status = 'won' WHERE id = ?").run(q.lead_id);
  const oid = nextOId();

  // Phase 4: Carry forward technical data from quotation or lead
  let orderTechDataId = q.technical_data_id || null;
  if (!orderTechDataId && q.lead_id) {
    const existingTd = db.prepare('SELECT id FROM technical_data WHERE lead_id = ? ORDER BY id DESC LIMIT 1').get(q.lead_id);
    if (existingTd) orderTechDataId = existingTd.id;
  }
  if (!orderTechDataId && q.lead_id && q.item) {
    // Initialize technical data record so order has a concrete technical handoff entity
    const initTd = db.prepare(`
      INSERT INTO technical_data (lead_id, technical_input, requirement_form, status, created_at, updated_at, updated_by)
      VALUES (?, ?, ?, 'draft', ?, ?, ?)
    `).run(q.lead_id, q.item, q.item, Date.now(), Date.now(), user.id);
    orderTechDataId = Number(initTd.lastInsertRowid);
  }

  const qItems = getQuotationItems(q.id, user, q);
  const orderBasePrice = Number(q.base_selling_price) || parseFloat(String(q.amount || '0').replace(/[^0-9.]/g, '')) || 0;
  const orderQty = Math.max(1, Number(q.quantity) || 1);
  const orderGross = Number(q.gross_amount) || (orderBasePrice * orderQty);
  const orderDiscPct = Number(q.discount_pct) || 0;
  const orderDiscAmt = Number(q.discount_amount) || 0;
  const orderNetAmt = Number(q.net_amount) || (orderGross - orderDiscAmt);
  const orderGstPct = q.gst_pct !== undefined && q.gst_pct !== null ? Number(q.gst_pct) : 18;
  const orderGstAmt = Number(q.gst_amount) || Math.round(orderNetAmt * (orderGstPct / 100) * 100) / 100;
  const orderTotalAmt = Number(q.total_amount) || Math.round((orderNetAmt + orderGstAmt) * 100) / 100;

  db.prepare(`INSERT INTO orders (
    id, lead_id, quote_id, technical_data_id, item, amount, stage, order_date,
    customer_po_number, customer_po_date, customer_po_file, payment_terms, agreed_delivery_date,
    base_selling_price, quantity, gross_amount, discount_pct, discount_amount,
    net_amount, gst_pct, gst_amount, total_amount, order_items_json, accepted_revision
  ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    oid, q.lead_id, q.id, orderTechDataId, q.item, q.amount, 'Order Received', Date.now(),
    poNumber,
    poDate && Number.isFinite(poDate) ? poDate : null,
    poFilePath,
    paymentTerms,
    deliveryDate && Number.isFinite(deliveryDate) ? deliveryDate : null,
    orderBasePrice,
    orderQty,
    orderGross,
    orderDiscPct,
    orderDiscAmt,
    orderNetAmt,
    orderGstPct,
    orderGstAmt,
    orderTotalAmt,
    JSON.stringify(qItems),
    Number(q.version_number) || 1
  );

  // D-E: new orders carry the "verified advance before production" setting as it is now.
  require('../services/production-advance-gate').stampNewOrder(oid);
  // 5 Dec 2026 (owner): and the "financial clearance by Accounts before production" setting (services/order-release.js).
  require('../services/order-release').stampNewOrder(oid);

  // Initialize Stage 1 technical questionnaire with inherited status
  const qStageNotes = orderTechDataId
    ? `Technical data inherited from Quotation ${q.id} (TIDS ID: ${orderTechDataId})`
    : 'Awaiting technical questionnaire completion';
  db.prepare(`
    INSERT INTO order_approval_stages (order_id, item, status, notes, updated_at)
    VALUES (?, 'technical_questionnaire', 'pending', ?, ?)
    ON CONFLICT(order_id, item) DO UPDATE SET notes = COALESCE(order_approval_stages.notes, excluded.notes)
  `).run(oid, qStageNotes, Date.now());

  requestFeedback('lead_closed', 'lead', q.lead_id, q.lead_id);
  const lead = db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(q.lead_id);
  if (lead && lead.owner_id) {
    awardPoints(lead.owner_id, getPointValue('lead_won'), 'lead_won', 'lead', q.lead_id);
    notifyQuotationEvent(q, 'won', lead.owner_id);
  }
  const createdOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(oid);
  notifyOrderReceived(createdOrder, lead ? lead.owner_id : null);
  db.prepare('UPDATE quotations SET updated_at = ? WHERE id = ?').run(Date.now(), q.id);
  try { require('../services/salesman-discount-rule').ensureColumns(); } catch (_) { /* older database */ }
  // D1 (13 Dec 2026): the quotation's plan, else the one Super Admin template that fits, else a "payment plan needed" exception.
  try { require('../services/payment-plan-auto').autoPlan(oid, user); } catch (e) { console.error('[payment plan auto]', e.message); }
  audit(user.id, 'quotation_won', 'quotation', q.id, {
    order_id: oid,
    lead_id: q.lead_id,
    amount: q.amount,
    net_amount: orderNetAmt,
    gst_amount: orderGstAmt,
    total_amount: orderTotalAmt,
    customer_po_number: poNumber,
    has_po_file: !!poFilePath,
    payment_terms: paymentTerms,
  });
  reply.json({
    order_id: oid,
    amount: q.amount,
    base_selling_price: orderBasePrice,
    quantity: orderQty,
    gross_amount: orderGross,
    discount_pct: orderDiscPct,
    discount_amount: orderDiscAmt,
    net_amount: orderNetAmt,
    gst_pct: orderGstPct,
    gst_amount: orderGstAmt,
    total_amount: orderTotalAmt,
    items: qItems,
  });
})();
  return reply.result();
}

router.post('/:id/win', requireModulePermission('quotations', 'E'), requireModulePermission('order_management', 'C'), (req, res, next) => {
  poUpload.any()(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message || 'PO file upload error' });
    try {
      const up = req.files && req.files.find((f) => f.fieldname === 'customer_po_file') || (req.files || [])[0];
      require('../services/sales-opportunity-workflow').assertOrderCanBeCreated(req.params.id, req.body || {}, up, req.files || []);
    } catch (e) { return res.status(e.status || 500).json({ error: e.message, ...(e.code ? { code: e.code } : {}) }); }
    next();
  });
}, (req, res) => {
  const r = convertQuotationToOrder({ quotationId: req.params.id, body: req.body, user: req.user, file: req.file, files: req.files });
  if (r.status < 300 && r.body && r.body.order_id) { try { require('../services/sales-opportunity-workflow').orderCreated(req.user, db.prepare('SELECT lead_id FROM orders WHERE id=?').get(r.body.order_id)?.lead_id, r.body.order_id); } catch (e) { console.error('[sales workflow] order link failed', e.message); } }
  res.status(r.status).json(r.body);
});

// POST /:id/share-link — create or reuse the tokenized customer proposal URL without claiming
// that email/WhatsApp delivery occurred. Keep quote visibility and approval gates aligned with
// the quotation send action.
// The single approval gate for anything that puts a quotation in front of the customer:
// share-link, send, and the public token portal (routes/quote-portal.js). Returns the 409
// refusal message, or null when the quotation may be shown.
// Records what a route handler would send, so handler logic can run as a plain function.
function makeReply() {
  return {
    _status: 200, _body: undefined,
    status(code) { this._status = code; return this; },
    json(payload) { this._body = payload; return this; },
    result() { return { status: this._status, body: this._body }; },
  };
}

function customerFacingBlockReason(q, action = 'share') {
  const verb = action === 'send' ? 'sending' : 'sharing';
  if (q.status === 'expired') return 'This quotation has expired. Revise it and obtain the required approval before sharing or accepting it.';
  if (q.valid_till) {
    const expiry = new Date(String(q.valid_till).length === 10 ? `${q.valid_till}T23:59:59+05:30` : q.valid_till).getTime();
    if (Number.isFinite(expiry) && expiry < Date.now()) return 'This quotation is past its validity date. Revise it and obtain the required approval before sharing or accepting it.';
  }
  if (q.approval_status === 'pending') return 'Quotation approval is still pending';
  if (q.approval_status === 'rejected') {
    return action === 'send' ? 'Quotation was rejected and must be revised before sending' : 'Rejected quotations must be revised before sharing';
  }
  if (q.approval_status === 'clarification_requested') return `Quotation requires clarification/revision before ${verb}`;
  return null;
}

router.post('/:id/share-link', requireModulePermission('quotations', 'E'), (req, res) => {
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id);
  if (!q) return res.status(404).json({ error: 'Quotation not found' });
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id);
  if (!quotationVisible(lead, req.user)) return res.status(403).json({ error: 'This quotation is outside your access scope' });
  const shareBlock = customerFacingBlockReason(q, 'share');
  if (shareBlock) return res.status(409).json({ error: shareBlock });

  const token = ensureQuotationToken(q.id);
  if (!token) return res.status(500).json({ error: 'Could not create a quotation share link' });
  const shareUrl = `${req.protocol}://${req.get('host')}/q/${token}`;
  // The link always serves the current revision; version_number tells the UI which one that is.
  res.status(201).json({ token, share_url: shareUrl, version_number: Number(q.version_number) || 1 });
});

// POST /:id/send — send/resend a quotation over a channel. A log-only attempt is not delivery.
// Super Admin audit S2: { delivery: 'manual', note } records that the user shared the quotation
// themselves (e.g. from their own phone or mailbox). It passes the same gates, moves a draft to Sent,
// and is recorded as delivery_mode 'manual' - never as system delivery.
/** Call-back time after a quotation is sent: the requested time when it is in the next 60 days, else the Super Admin's
 * rule (Setup > Sales rules > Quotation follow-up; default 11:00 IST the next day). A same-day time that has already
 * passed (or is under 30 minutes away) moves to the next day. */
function quotationFollowUpAt(requested, now = Date.now(), ownerId = null) {
  const ts = typeof requested === 'number' ? requested : (requested ? new Date(String(requested)).getTime() : NaN);
  if (Number.isFinite(ts) && ts > now && ts <= now + 60 * 24 * 3600 * 1000) return ts;
  let rule = { callback_after_days: 1, callback_time: '11:00' };
  try { rule = require('./settings').getQuotationFollowupRules(); } catch (_) { /* defaults */ }
  const [hh, mm] = String(rule.callback_time).split(':').map(Number);
  const IST = 5.5 * 3600 * 1000; const DAY = 24 * 3600 * 1000;
  const at = (days) => { const d = new Date(now + IST + days * DAY); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), hh, mm) - IST; };
  let t = at(rule.callback_after_days);
  if (t <= now + 30 * 60 * 1000) t = at(rule.callback_after_days + 1);
  // 18 Dec 2026 (Batch 1, B14): a date the CRM sets by itself is a working day of the person who will call.
  try { t = require('../services/working-days').toWorkingDay(t, ownerId); } catch (_) { /* keep the date */ }
  return t;
}

/** The quotation e-mail in the branded layout (services/email-layout.js); the caller attaches the PDF. */
function quotationEmail(q, lead, user, viewLink, pdfBuffer) {
  const lhSvc = require('../services/quotation-letterhead');
  const layout = require('../services/email-layout');
  const lh = lhSvc.get();
  const brand = layout.brandName(lh.company_name);
  const ref = lhSvc.quotationRef(q, lh);
  const total = Number(q.total_amount) || 0;
  const owner = lead && lead.owner_id ? db.prepare('SELECT name, business_mobile_number FROM users WHERE id = ?').get(lead.owner_id) : null;
  const contact = owner || (user ? { name: user.name, business_mobile_number: null } : null);
  const mail = layout.render({
    kind: 'info', title: `Thank you for your interest in ${brand}!`,
    name: lead ? (lead.name || lead.company) : null,
    paragraphs: [`We are pleased to share our quotation for ${q.item || 'your requirement'}. ${pdfBuffer ? 'Please review the attached document' : 'Please review it'} and let us know if you have any question.`],
    files: pdfBuffer ? [{ name: `Technopac_Quotation_${q.id}.pdf`, size: pdfBuffer.length }] : [],
    facts: [
      { label: 'Quotation No.', value: ref },
      { label: 'Total incl. GST', value: total ? `\u20B9${total.toLocaleString('en-IN', { maximumFractionDigits: 0 })}` : '', big: true },
      { label: 'Valid till', value: q.valid_till || '' },
    ],
    stepsTitle: 'Action required',
    steps: ['Review the quotation, the technical details and the terms.', 'Reply to this e-mail or call your contact to confirm the order or ask for any change.'],
    button: viewLink ? { label: 'View Proposal Online', url: viewLink } : null,
    contact: contact && contact.name ? { name: contact.name, phone: contact.business_mobile_number } : null,
    preheader: `Quotation ${ref} for ${q.item || 'your requirement'}`,
  });
  return { subject: `Your Quotation ${ref} - ${brand}`, ...mail };
}

// Returns { status, body }.
async function sendQuotation({ quotationId, body, user }) {
  const reply = makeReply();
  await (async () => {
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(quotationId);
  if (!q) return reply.status(404).json({ error: 'Quotation not found' });
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id);
  if (!quotationVisible(lead, user)) return reply.status(403).json({ error: 'This quotation is outside your access scope' });
  try { require('../services/sales-opportunity-workflow').assertQuotationAllowed(q.lead_id, 'send'); }
  catch (e) { return reply.status(e.status || 500).json({ error: e.message, ...(e.code ? { code: e.code } : {}) }); }
  const { channel } = body;
  if (!SEND_CHANNELS.includes(channel)) {
    return reply.status(400).json({ error: 'channel must be one of: ' + SEND_CHANNELS.join(', ') });
  }
  // 13 Dec 2026 (SE corrections D4): no WhatsApp to a number Inside Sales is verifying; e-mail stays available.
  if (channel === 'WhatsApp' && lead && lead.disposition === 'wrong_number') {
    return reply.status(409).json({ error: 'This number is marked wrong and is with Inside Sales to verify, so WhatsApp is off for now. Send the quotation by e-mail.', code: 'NUMBER_TO_VERIFY' });
  }
  const sendBlock = customerFacingBlockReason(q, 'send');
  if (sendBlock) return reply.status(409).json({ error: sendBlock });

  // Generate official server-side PDF with graceful fallback
  let pdfBuffer = null;
  try {
    pdfBuffer = await generateQuotationPdf(q.id);
  } catch (pdfErr) {
    console.warn(`[quotation-send] PDF generation fallback: ${pdfErr.message}`);
  }

  // Ensure tokenized tracking link exists for this quotation
  const token = ensureQuotationToken(q.id);
  const viewUrl = `/q/${token}`;
  // A link in a customer's e-mail or WhatsApp must be absolute (audit, 3 Nov 2026): the relative /q/... opened nothing.
  const publicBase = String(process.env.APP_BASE_URL || '').replace(/\/+$/, '');
  const viewLink = publicBase ? `${publicBase}${viewUrl}` : '';

  const message = `Your quotation ${q.id} for ${q.item || 'your requirement'} (₹${q.amount}) from Technopac${q.valid_till ? `, valid till ${q.valid_till}` : ''}.${viewLink ? `\nView Proposal Online: ${viewLink}` : ''}`;
  const manualShare = body && (body.delivery === 'manual' || body.manual === true);
  // 19 Dec 2026 (services/share-status.js): WhatsApp / the mail app opened on the employee's device is only "Sharing
  // initiated". It is recorded, but it does not move the quotation to Sent or book the follow-up; the employee confirms
  // afterwards (delivery 'manual' = "I sent it"), or a provider send does.
  const appOpened = !manualShare && body && body.delivery === 'app_opened';
  const manualNote = (manualShare || appOpened) && body.note ? String(body.note).trim().slice(0, 500) : null;
  let result;
  if (manualShare) {
    result = { sent: false, mode: 'manual', shared_manually: true };
  } else if (appOpened) {
    result = { sent: false, mode: 'app_opened' };
  } else if (channel === 'WhatsApp') {
    const whatsappMessage = message;
    // WhatsApp Cloud API (4 Nov 2026): the PDF goes as a document; with WA_TEMPLATE_QUOTATION set, as an approved
    // template (needed when the customer has not written in the last 24 hours) with the PDF as its header.
    const { waTemplateFor } = require('../services/notify');
    const qRef = require('../services/quotation-letterhead').quotationRef(q);
    result = await sendWhatsApp({ to: lead ? lead.phone : null, message: whatsappMessage, quotationId: q.id,
      template: waTemplateFor('quotation', [lead ? (lead.name || lead.company || 'Customer') : 'Customer', qRef, q.item || 'your requirement']),
      document: pdfBuffer ? { buffer: pdfBuffer, filename: `Technopac_Quotation_${q.id}.pdf`, caption: whatsappMessage } : null });
  } else {
    const attachments = pdfBuffer ? [{ filename: `Technopac_Quotation_${q.id}.pdf`, content: pdfBuffer }] : [];
    const mail = quotationEmail(q, lead, user, viewLink, pdfBuffer);
    // Replies go to the person who sent it (the contact named in the e-mail), not to the company mailbox.
    const sender = user && user.id ? db.prepare('SELECT name, email FROM users WHERE id = ?').get(user.id) : null;
    result = await sendEmail({ to: lead ? lead.email : null, subject: mail.subject, text: mail.text, html: mail.html, attachments: [...mail.attachments, ...attachments], ...require('../services/notify').replyToFor(sender) });
  }

  const now = Date.now();
  const deliveryStatus = manualShare ? 'shared_manually' : appOpened ? 'sharing_initiated' : (result?.sent ? 'sent' : (result?.error ? 'failed' : 'not_sent'));
  const deliveryMode = result?.mode || 'log';
  const info = db.prepare('INSERT INTO quotation_sends (quotation_id, channel, sent_by, created_at, delivery_status, delivery_mode) VALUES (?,?,?,?,?,?)')
    .run(q.id, channel, user.id, now, deliveryStatus, deliveryMode);

  // Log in outbound_messages for enterprise delivery and response tracking
  const recipientTarget = channel === 'WhatsApp' ? (lead ? lead.phone : null) : (lead ? lead.email : null);
  const msgId = logOutboundMessage({
    channel,
    recipient: recipientTarget || '(unspecified)',
    template: 'new_quotation',
    subject: `Quotation ${q.id} from Technopac Automation`,
    body: message,
    entity_type: 'quotation',
    entity_id: q.id,
    lead_id: q.lead_id,
    status: deliveryStatus,
    delivery_mode: deliveryMode,
    step_number: 1,
    token,
    sent_at: (result?.sent || manualShare) ? now : null,
  });

  // Only provider-confirmed delivery or a recorded manual share moves a draft to Sent or schedules a follow-up.
  const isFirstSend = q.status === 'draft';
  let followUpAt = null;
  if (result?.sent || manualShare) {
    // Every quotation sent has a call-back on the owner's My Day (owner, 30 Oct 2026): the time the engineer picked
    // (body.follow_up_at, within 60 days), otherwise 11:00 the next day. It is the enquiry's one open follow-up task.
    followUpAt = quotationFollowUpAt(body && body.follow_up_at, now, lead && lead.owner_id);
    db.prepare("UPDATE quotations SET sent_via = ?, status = ?, next_followup_at = ?, updated_at = ? WHERE id = ?")
      .run(channel, isFirstSend ? 'sent' : q.status, followUpAt, now, q.id);
    if (isFirstSend) {
      const ql = db.prepare('SELECT id, status FROM leads WHERE id = ?').get(q.lead_id);
      const moved = db.prepare("UPDATE leads SET status = 'quoted' WHERE id = ? AND status NOT IN ('won','lost','quoted')").run(q.lead_id).changes;
      if (moved && ql) require('./leads').auditStage(user || null, ql, 'quoted', `Quotation ${q.id} sent to the customer`, 'quotation');
    }
    if (lead && lead.owner_id) notifyQuotationEvent({ ...q, sent_via: channel }, 'sent', lead.owner_id);
    if (lead && lead.owner_id && !['won', 'lost'].includes(lead.status)) {
      try {
        require('./leads').upsertFollowUpTask(lead.id, lead.owner_id, followUpAt, `Quotation ${q.id} sent - call ${lead.name || 'the customer'} to check they received it and take their feedback`, 'Follow-up Call');
      } catch (_) { /* never block the send */ }
    }
  }
  // Thank-you to the customer (owner, 3 Nov 2026), on the channel the quotation did not just go by: shared on WhatsApp
  // → the e-mail carries the PDF; e-mailed → a one-tap WhatsApp note. Never blocks the send.
  let customerMessage = null;
  if (result?.sent || manualShare) {
    const tp = require('../services/customer-touchpoints');
    const emailedNow = channel === 'Email' && result?.sent;
    customerMessage = tp.notifyCustomer('quotation_sent', {
      lead, entityType: 'quotation', entityId: q.id, quotation: q.id, product: q.item, link: viewLink ? `View it online: ${viewLink}` : '',
      follow_up: tp.when(followUpAt), userId: user.id,
      skipEmail: emailedNow ? 'The quotation itself was e-mailed' : null,
      skipWhatsApp: channel === 'WhatsApp' ? 'The quotation itself was shared on WhatsApp' : null,
      attachments: !emailedNow && pdfBuffer ? [{ filename: `Technopac_Quotation_${q.id}.pdf`, content: pdfBuffer }] : [],
    });
  }
  audit(user.id, (result?.sent || manualShare) ? 'quotation_sent' : 'quotation_send_attempted', 'quotation', q.id, {
    channel,
    shared_manually: !!manualShare,
    app_opened: !!appOpened,
    note: manualNote,
    delivery_status: deliveryStatus,
    delivery_mode: deliveryMode,
    is_first_send: isFirstSend,
    pdf_attached: !!pdfBuffer,
    token,
    message_id: msgId,
  });

  reply.status(201).json({ id: info.lastInsertRowid, quotation_id: q.id, channel, sent_by: user.id, created_at: now, pdf_generated: !!pdfBuffer, token, view_url: viewUrl, message_id: msgId, delivery_status: deliveryStatus, follow_up_at: followUpAt, ...result, customer_message: customerMessage });
})();
  return reply.result();
}

router.post('/:id/send', requireModulePermission('quotations', 'E'), async (req, res) => {
  const r = await sendQuotation({ quotationId: req.params.id, body: req.body, user: req.user });
  if (r.status < 300 && r.body && r.body.sent) { try { require('../services/sales-opportunity-workflow').quotationSent(req.user, req.params.id); } catch (e) { if (e.status) return res.status(e.status).json({ error: e.message, code: e.code }); console.error('[sales workflow] quotation sent link failed', e.message); } }
  res.status(r.status).json(r.body);
});

// GET /api/quotations/:id/pdf — streams the server-generated official PDF
router.get('/:id/pdf', requireModulePermission('quotations', 'V'), async (req, res) => {
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id);
  if (!q) return res.status(404).json({ error: 'Quotation not found' });
  if (quotePricesHidden(q, req.user)) return res.status(403).json({ error: 'The quotation document carries prices and is not available to your role', code: 'MONEY_RESTRICTED' });
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id);
  if (!quotationVisible(lead, req.user)) {
    return res.status(403).json({ error: 'This quotation is outside your access scope' });
  }

  // Optional ?revision=N renders that archived revision from its snapshot. Checked after the
  // scope check so an out-of-scope user learns nothing about which revisions exist.
  let revision = null;
  if (req.query.revision !== undefined) {
    if (!/^[1-9]\d*$/.test(String(req.query.revision))) {
      return res.status(400).json({ error: 'revision must be a positive integer' });
    }
    revision = Number(req.query.revision);
    const currentVersion = Number(q.version_number) || 1;
    if (revision !== currentVersion
      && !db.prepare('SELECT 1 FROM quotation_revisions WHERE quotation_id = ? AND version_number = ?').get(q.id, revision)) {
      return res.status(404).json({ error: 'Revision not found' });
    }
  }

  try {
    const pdfBuffer = await generateQuotationPdf(q.id, { revision });
    const revSuffix = revision !== null && revision !== (Number(q.version_number) || 1) ? `_v${revision}` : '';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="Technopac_Quotation_${q.id}${revSuffix}.pdf"`);
    res.send(pdfBuffer);
  } catch (err) {
    console.error('[quotations] PDF generation error:', err);
    res.status(500).json({ error: 'Failed to generate quotation PDF: ' + err.message });
  }
});

router.get('/:id/sends', requireModulePermission('quotations', 'V'), (req, res) => {
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id);
  if (!q) return res.status(404).json({ error: 'Quotation not found' });
  if (!quotationVisible(db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id), req.user)) {
    return res.status(403).json({ error: 'This quotation is outside your access scope' });
  }
  const rows = db.prepare(`
    SELECT s.*, u.name as sent_by_name FROM quotation_sends s
    LEFT JOIN users u ON u.id = s.sent_by
    WHERE s.quotation_id = ? ORDER BY s.created_at DESC
  `).all(req.params.id);
  res.json(rows);
});

// Runs BEFORE multer, so an unauthorized/nonexistent/malformed id is rejected before multer's
// disk-storage `destination` callback ever builds a filesystem path from it. Found during the
// CRM-wide audit: multer's `destination` (above) previously ran first, joining raw
// `req.params.id` into a path and mkdir'ing it before any check — a crafted id could cause an
// out-of-bounds directory to be created before the request was ultimately rejected. Since a
// real quotation id is always a server-generated `QT-####` string, requiring the id to match a
// real, visible quotation here also rules out any path-traversal-shaped id reaching multer.
function requireQuotationAccess(req, res, next) {
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id);
  if (!q) return res.status(404).json({ error: 'Quotation not found' });
  if (!quotationVisible(db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id), req.user)) {
    return res.status(403).json({ error: 'This quotation is outside your access scope' });
  }
  next();
}

// -- Quotation document uploads -- (each re-checks visibility so a Service Engineer/unrelated
// salesperson can neither browse nor exfiltrate another team's quotation documents)
router.post('/:id/files', requireModulePermission('quotations', 'C'), requireQuotationAccess, upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

  const qv = db.prepare('SELECT version_number FROM quotations WHERE id = ?').get(req.params.id) || {};
  const row = {
    quotation_id: req.params.id, original_name: req.file.originalname,
    file_path: req.file.filename, uploaded_by: req.user.id, created_at: Date.now(),
    version_number: Number(qv.version_number) || 1,
  };
  const info = db.prepare(`INSERT INTO quotation_files (quotation_id, original_name, file_path, uploaded_by, created_at, version_number)
    VALUES (@quotation_id,@original_name,@file_path,@uploaded_by,@created_at,@version_number)`).run(row);
  audit(req.user.id, 'quotation_document_uploaded', 'quotation', req.params.id, { file: req.file.originalname, version_number: row.version_number });
  res.status(201).json({ ...row, id: info.lastInsertRowid });
});

router.get('/:id/files', requireModulePermission('quotations', 'V'), (req, res) => {
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id);
  if (!q) return res.status(404).json({ error: 'Quotation not found' });
  if (!quotationVisible(db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id), req.user)) {
    return res.status(403).json({ error: 'This quotation is outside your access scope' });
  }
  const rows = db.prepare('SELECT * FROM quotation_files WHERE quotation_id = ? ORDER BY created_at DESC').all(req.params.id);
  res.json(rows);
});

router.get('/:id/files/:fileId/download', requireModulePermission('quotations', 'V'), (req, res) => {
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id);
  if (q && quotePricesHidden(q, req.user)) return res.status(403).json({ error: 'Quotation files are not available to your role', code: 'MONEY_RESTRICTED' });
  if (!q || !quotationVisible(db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id), req.user)) return res.status(404).end();
  const row = db.prepare('SELECT * FROM quotation_files WHERE id = ? AND quotation_id = ?').get(req.params.fileId, req.params.id);
  if (!row) return res.status(404).end();
  res.download(uploadPaths.readPath('quotations', row.quotation_id, row.file_path), row.original_name);
});

router.delete('/:id/files/:fileId', requireModulePermission('quotations', 'E'), (req, res) => {
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id);
  if (!q) return res.status(404).json({ error: 'Quotation not found' });
  if (!quotationVisible(db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id), req.user)) {
    return res.status(403).json({ error: 'This quotation is outside your access scope' });
  }
  const row = db.prepare('SELECT * FROM quotation_files WHERE id = ? AND quotation_id = ?').get(req.params.fileId, req.params.id);
  if (!row) return res.status(404).end();
  const fileVersion = Number(row.version_number) || Number(q.version_number) || 1;
  if (fileVersion === (Number(q.version_number) || 1) && ['pending', 'approved'].includes(q.approval_status)) {
    return res.status(409).json({ error: 'This document belongs to a revision that is pending or approved and is kept as the approval record', code: 'DOCUMENT_LOCKED' });
  }
  if (Number(row.uploaded_by) !== Number(req.user.id) && !checkModulePermission(req.user, 'discount_approvals', 'A')) {
    return res.status(403).json({ error: 'Only the person who uploaded this document or an approver can remove it' });
  }
  audit(req.user.id, 'quotation_document_deleted', 'quotation', req.params.id, { file: row.original_name, version_number: fileVersion });
  fs.unlink(uploadPaths.readPath('quotations', row.quotation_id, row.file_path), () => {});
  db.prepare('DELETE FROM quotation_files WHERE id = ?').run(row.id);
  res.json({ ok: true });
});

module.exports = router;
module.exports.recordCustomerResponse = recordCustomerResponse;
module.exports.convertQuotationToOrder = convertQuotationToOrder;
module.exports.sendQuotation = sendQuotation;
module.exports.quotationVisible = quotationVisible;
module.exports.sanitizeQuotationForUser = sanitizeQuotationForUser;
module.exports.approvalEligibility = approvalEligibility;
module.exports.customerFacingBlockReason = customerFacingBlockReason;
// 4 Dec 2026: used by services/quotation-manager-revision.js (manager "Edit & send back") to save a revision exactly
// like an ordinary edit (archive the old version, keep price-list links).
module.exports.archiveQuotationVersion = archiveQuotationVersion;
module.exports.saveQuotationItems = saveQuotationItems;
module.exports.existingPriceListIds = existingPriceListIds;
module.exports.runQuotationExpirySweep = function runQuotationExpirySweep() {
  const now = Date.now();
  let expired = 0;
  db.prepare("SELECT * FROM quotations WHERE status IN ('sent','viewed') AND valid_till IS NOT NULL").all().forEach((q) => {
    const expiry = new Date(q.valid_till).getTime();
    if (!Number.isFinite(expiry) || expiry > now) return;
    const info = db.prepare("UPDATE quotations SET status = 'expired', updated_at = ? WHERE id = ? AND status IN ('sent','viewed')").run(now, q.id);
    if (!info.changes) return;
    const lead = db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(q.lead_id);
    if (lead && lead.owner_id) notifyQuotationEvent(q, 'expired', lead.owner_id);
    audit(null, 'quotation_expired', 'quotation', q.id, { valid_till: q.valid_till });
    expired++;
  });
  return expired;
};

module.exports.quotationFollowUpAt = quotationFollowUpAt;
module.exports.effectiveApproverTier = effectiveApproverTier; // the workspace's guided next step (18 Dec 2026) // tests (quotation follow-up rules, 19 Nov 2026)
module.exports.readQuotationRows = readQuotationRows; // 22 Dec 2026: compared with the full read by test/lead-scope-read-verification.js
