'use strict';
/**
 * Manager revision of a quotation (4 Dec 2026, owner's testing sheet, State Head panel: "add an edit option to change
 * the quotation value and send the revised quotation back ... automatically to the Sales Engineer or Branch Head who
 * sent it ... and show the status (revised, approved ...)"). The same applies to the Branch Head panel.
 *
 * A State Head, Branch Head, Sales Head / Director or the Super Admin who can see the enquiry and holds Edit + Approve on
 * Quotations may change the quantity, discount % (or, for a line not in the price list, the unit price) of a quotation
 * someone else prepared. The change is saved as a new version (the old one stays in the revision history) and:
 *   - within the reviser's own approval limit (State Head / Branch Head limits on the Super Admin's Price list & discounts
 *     card, the discount policy for other roles, no limit for the Super Admin) it is approved at once and goes back to the
 *     person who sent it, ready to send to the customer (status draft);
 *   - above that limit, below the floor price or the minimum margin, it goes to the Super Admin for approval.
 * Either way the sender (quotation creator) and the enquiry owner are told, and the quotation shows "Revised by ...".
 */
const db = require('../db');
const { checkModulePermission, getEffectiveDiscountPolicy, calculateQuotationCommercials } = require('./rbac-discount-engine');

const REVISER_TIERS = ['state_head', 'branch_head', 'sales_head', 'sales_director', 'super_admin'];
const CLOSED = ['won', 'lost', 'expired', 'cancelled', 'closed'];
const TIER_LABEL = { state_head: 'State Head', branch_head: 'Branch Head', sales_head: 'Sales Head', sales_director: 'Sales Director', super_admin: 'Super Admin' };
const fail = (status, message, code) => { const e = new Error(message); e.status = status; if (code) e.extra = { code }; throw e; };
const routes = () => require('../routes/quotations');

function ensureColumns() {
  try {
    const cols = db.prepare('PRAGMA table_info(quotations)').all().map((c) => c.name);
    const add = (n, t) => { if (cols.length && !cols.includes(n)) db.exec(`ALTER TABLE quotations ADD COLUMN ${n} ${t}`); };
    add('manager_revised_by', 'INTEGER'); add('manager_revised_tier', 'TEXT'); add('manager_revised_at', 'INTEGER');
    add('manager_revised_version', 'INTEGER'); add('manager_revised_note', 'TEXT');
  } catch (_) { /* added on the next start-up */ }
}

const isSA = (u) => u.tier === 'super_admin' || u.role === 'admin';
/** Why `user` may not revise `q` (null = allowed). Read-only; used for the screen's button and by revise(). */
function blockReason(q, lead, user) {
  if (!q || !lead || !user) return 'Quotation not found';
  if (!REVISER_TIERS.includes(user.tier) && !isSA(user)) return 'Only a State Head, Branch Head, Sales Head or the Super Admin revises another person\'s quotation.';
  if (!routes().quotationVisible(lead, user)) return 'This quotation is outside your access scope.';
  if (!isSA(user) && !(checkModulePermission(user, 'quotations', 'E') && checkModulePermission(user, 'quotations', 'A'))) return 'Your role needs Edit and Approve on Quotations (set by the Super Admin).';
  if (CLOSED.includes(String(q.status || '').toLowerCase())) return `A ${q.status} quotation cannot be revised.`;
  // orders.quotation_id is a later column (not on every database): fall back to an order on the same enquiry.
  const orderCols = db.prepare('PRAGMA table_info(orders)').all().map((c) => c.name);
  const hasOrder = orderCols.includes('quotation_id') ? db.prepare('SELECT 1 FROM orders WHERE quotation_id = ? LIMIT 1').get(q.id) : (q.lead_id ? db.prepare('SELECT 1 FROM orders WHERE lead_id = ? LIMIT 1').get(q.lead_id) : null);
  if (hasOrder) return 'An order was already made from this quotation.';
  if (Number(q.created_by) === Number(user.id)) return 'This is your own quotation: edit it from the quotation itself.';
  return null;
}

/** The reviser's own discount limit in %. */
function limitFor(user, lead, comm) {
  if (isSA(user)) return 100;
  const sdr = require('./salesman-discount-rule');
  if (user.tier === 'state_head') return Number(sdr.stateHeadLimit()) || 0;
  const policy = getEffectiveDiscountPolicy(user, { product_category: comm.product_category, branch_or_state: lead.state || user.state, transaction_type: comm.transaction_type });
  if (user.tier === 'branch_head') return Number(sdr.branchHeadLimit()) || Number(policy.max_discount_pct) || 0;
  return Number(policy.max_discount_pct) || 0;
}

function currentLines(q) {
  const rows = db.prepare('SELECT * FROM quotation_items WHERE quotation_id = ? ORDER BY line_number ASC, id ASC').all(q.id);
  if (rows.length) return rows;
  return [{ line_number: 1, item_name: q.item, product_code: q.product_code, machine_id: null, description: null, product_category: q.product_category,
    quantity: q.quantity || 1, unit_price: Number(q.base_selling_price) || Number(q.amount) || 0, discount_pct: Number(q.discount_pct) || 0, gst_pct: q.gst_pct ?? 18 }];
}

/**
 * body: { lines: [{ line_number, quantity?, discount_pct?, unit_price? }], reason (required, 5+ chars), valid_till? }
 * Returns { quotation, outcome: 'approved' | 'sent_to_super_admin', notified: [names] }.
 */
function revise(user, id, body = {}) {
  ensureColumns();
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);
  if (!q) fail(404, 'Quotation not found');
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id);
  const why = blockReason(q, lead, user);
  if (why) fail(why === 'Quotation not found' ? 404 : (/scope|role|Only a/.test(why) ? 403 : 409), why, 'REVISION_NOT_ALLOWED');
  const reason = String(body.reason || '').trim();
  if (reason.length < 5) fail(400, 'Write what you changed and why (at least a few words) - the sender sees it.', 'REASON_REQUIRED');
  const changes = new Map((Array.isArray(body.lines) ? body.lines : []).map((l) => [Number(l.line_number), l]));
  const old = currentLines(q);
  const raw = old.map((r, i) => {
    const c = changes.get(Number(r.line_number || i + 1)) || {};
    const qty = c.quantity !== undefined ? Math.floor(Number(c.quantity)) : Number(r.quantity) || 1;
    const disc = c.discount_pct !== undefined ? Number(c.discount_pct) : Number(r.discount_pct) || 0;
    if (!Number.isFinite(qty) || qty < 1 || qty > 10000) fail(400, `Line ${i + 1}: quantity must be 1 or more.`, 'BAD_LINE');
    if (!Number.isFinite(disc) || disc < 0 || disc > 100) fail(400, `Line ${i + 1}: discount must be between 0 and 100%.`, 'BAD_LINE');
    const unit = c.unit_price !== undefined ? Number(c.unit_price) : Number(r.unit_price) || 0;
    if (!Number.isFinite(unit) || unit < 0) fail(400, `Line ${i + 1}: unit price must be 0 or more.`, 'BAD_LINE');
    return { item_name: r.item_name, product_code: r.product_code, machine_id: r.machine_id, description: r.description, product_category: r.product_category,
      quantity: qty, unit_price: unit, discount_pct: +disc.toFixed(2), gst_pct: r.gst_pct ?? 18 };
  });
  const comm = calculateQuotationCommercials({ item: q.item, product_code: q.product_code, product_category: q.product_category || lead.category,
    transaction_type: q.transaction_type || 'machine_quotation', gst_pct: q.gst_pct ?? 18, items: raw });
  const changed = Math.abs((Number(q.total_amount) || 0) - comm.total_amount) > 0.01 || Math.abs((Number(q.discount_pct) || 0) - comm.discount_pct) > 0.001
    || (Number(q.quantity) || 1) !== comm.quantity || (body.valid_till !== undefined && body.valid_till !== q.valid_till);
  if (!changed) fail(400, 'Nothing changed: edit a quantity or discount first.', 'NO_CHANGE');
  if (body.valid_till !== undefined && body.valid_till && !/^\d{4}-\d{2}-\d{2}$/.test(String(body.valid_till))) fail(400, 'Valid till must be a date.', 'BAD_DATE');

  const pct = Math.max(comm.discount_pct || 0, comm.max_line_discount_pct || 0);
  const limit = limitFor(user, lead, comm);
  const needsSA = !isSA(user) && (pct > limit || comm.below_floor_price || comm.below_min_margin);
  const now = Date.now();
  const prevVersion = Number(q.version_number) || 1;
  const nextVersion = prevVersion + 1;
  const label = TIER_LABEL[user.tier] || 'Manager';
  const note = `${label} ${user.name} revised v${prevVersion} → v${nextVersion}: ${reason}`.slice(0, 1000);
  const { archiveQuotationVersion, saveQuotationItems, existingPriceListIds } = routes();
  const ids = existingPriceListIds(q.id);
  db.transaction(() => {
    archiveQuotationVersion(q, { reason: note, previousItems: old, actorId: user.id, now });
    db.prepare(`UPDATE quotations SET item = ?, amount = ?, quantity = ?, base_selling_price = ?, gross_amount = ?, discount_pct = ?, discount_amount = ?,
        net_amount = ?, gst_pct = ?, gst_amount = ?, total_amount = ?, unit_cost = ?, margin_pct = ?, discount_reason = ?, valid_till = ?,
        status = CASE WHEN status IN ('sent', 'viewed') THEN 'draft' ELSE status END,
        approval_status = ?, required_approver_tier = ?, current_approver_tier = ?, approval_rule = ?, approved_by = ?, approved_at = ?,
        approved_discount_pct = ?, approval_reason = ?, version_number = ?, updated_at = ?,
        manager_revised_by = ?, manager_revised_tier = ?, manager_revised_at = ?, manager_revised_version = ?, manager_revised_note = ?
      WHERE id = ?`).run(
      comm.item_summary || q.item, String(comm.total_amount), comm.quantity, comm.base_selling_price, comm.gross_amount, comm.discount_pct, comm.discount_amount,
      comm.net_amount, comm.gst_pct, comm.gst_amount, comm.total_amount, comm.unit_cost, comm.margin_pct, reason.slice(0, 500),
      body.valid_till !== undefined ? (body.valid_till || null) : q.valid_till,
      needsSA ? 'pending' : (comm.discount_pct > 0 ? 'approved' : 'not_required'), needsSA ? 'super_admin' : null, needsSA ? 'super_admin' : null, null,
      needsSA ? null : user.id, needsSA ? null : now, needsSA ? null : comm.discount_pct, note, nextVersion, now,
      user.id, user.tier, now, nextVersion, reason.slice(0, 1000), q.id);
    saveQuotationItems(q.id, comm.items, ids);
    db.prepare(`INSERT INTO quotation_discount_approvals (quotation_id, version_number, requested_by, requested_by_tier, requested_discount_pct, approved_discount_pct,
        discount_amount, base_amount, net_amount, discount_reason, action, actor_id, actor_name, actor_tier, escalated_to_tier, remarks, created_at, target_approver_tier)
      VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      q.id, nextVersion, q.created_by, comm.discount_pct, needsSA ? null : comm.discount_pct, comm.discount_amount || 0, comm.gross_amount || 0, comm.net_amount || 0,
      reason.slice(0, 500), needsSA ? 'escalated' : 'approved', user.id, user.name, user.tier, needsSA ? 'super_admin' : null,
      needsSA ? `${note} - above the ${label}'s limit (${limit}%), sent to the Super Admin` : `Revised and approved: ${note}`, now, needsSA ? 'super_admin' : user.tier);
    db.prepare('INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(user.id, 'quotation_manager_revised', 'quotation', q.id,
      JSON.stringify({ from_version: prevVersion, to_version: nextVersion, old_total: q.total_amount, new_total: comm.total_amount, old_discount_pct: q.discount_pct, new_discount_pct: comm.discount_pct, outcome: needsSA ? 'sent_to_super_admin' : 'approved', reason }), now);
  })();
  const cur = db.prepare('SELECT * FROM quotations WHERE id = ?').get(q.id);
  const notes = require('../routes/notifications');
  const to = [...new Set([q.created_by, lead.owner_id].filter(Boolean).map(Number))].filter((x) => x !== Number(user.id));
  const told = [];
  for (const uid of to) {
    try { notes.notifyQuotationEvent({ ...cur, _revised_by: `${label} ${user.name}`, _revised_note: reason, _revised_outcome: needsSA ? 'sent_to_super_admin' : 'approved' }, 'revised', uid); const n = db.prepare('SELECT name FROM users WHERE id = ?').get(uid); if (n) told.push(n.name); } catch (_) { /* never block the revision */ }
  }
  if (needsSA) { try { notes.notifyQuotationApprovalRequest(cur, lead.owner_id); } catch (_) { /* optional */ } }
  return { quotation: routes().sanitizeQuotationForUser(cur, user), outcome: needsSA ? 'sent_to_super_admin' : 'approved', limit_pct: limit, notified: told };
}

/** Badge text for screens: "Revised by State Head (v3)" when the current version is a manager revision. */
function revisedLabel(q) {
  if (!q || !q.manager_revised_tier || Number(q.manager_revised_version) !== Number(q.version_number)) return null;
  return `Revised by ${TIER_LABEL[q.manager_revised_tier] || 'manager'} (v${q.version_number})`;
}

module.exports = { revise, blockReason, revisedLabel, ensureColumns, currentLines, REVISER_TIERS };
