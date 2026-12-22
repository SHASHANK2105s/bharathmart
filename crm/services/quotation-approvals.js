'use strict';

/**
 * Quotation approval queue and details (23 Oct 2026). Read-only views over the existing quotation workflow:
 * scope comes from routes/quotations.js quotationVisible (State Head = own state; company-wide only for authorised
 * roles), "may decide" comes from approvalEligibility (the same checks the decision endpoint enforces), and line items
 * are masked by sanitizeQuotationForUser (cost / margin only for users entitled to them). Decisions themselves still go
 * through POST /api/quotations/:id/discount-decision.
 */

const db = require('../db');

const DAY = 86400000; const IST = 5.5 * 3600000;
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const istDay = (ms) => new Date(Number(ms) + IST).toISOString().slice(0, 10);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const parseAmount = (v) => { if (v == null || v === '') return 0; if (typeof v === 'number') return v > 0 ? v : 0; const c = String(v).replace(/[^0-9.]/g, ''); return c ? parseFloat(c) || 0 : 0; };
const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
const TIER_LABEL = { super_admin: 'Super Admin', sales_head: 'Sales Head', sales_director: 'Sales Director', state_head: 'State Head', branch_head: 'Branch Head', sales_manager: 'Sales Manager', service_manager: 'Service Manager' };
const STATUS_LABEL = { draft: 'Draft', sent: 'Sent', viewed: 'Viewed', accepted: 'Accepted', won: 'Won', lost: 'Lost', rejected: 'Rejected', expired: 'Expired' };
const TABS = ['all', 'pending', 'approved', 'rejected', 'sent', 'converted', 'high_value', 'lost'];
// Lost = the customer rejected it, it expired, or it was marked lost (quotation status, not the discount decision).
const LOST = ['rejected', 'expired', 'lost'];
// High value = at or above the lowest high-value threshold set in an ACTIVE discount approval policy. No active policy
// threshold -> null, and the screen says so (owner decision: never invent a threshold).
function highValueThreshold() {
  try {
    const r = db.prepare("SELECT MIN(high_value_threshold) AS t FROM discount_approval_policies WHERE status = 'active' AND high_value_threshold > 0").get();
    return r && Number(r.t) > 0 ? Number(r.t) : null;
  } catch (_) { return null; }
}

function quoteRoutes() { return require('../routes/quotations'); }

const grossOf = (q) => (num(q.gross_amount) > 0 ? num(q.gross_amount) : parseAmount(q.amount));
const finalOf = (q) => (num(q.net_amount) > 0 ? num(q.net_amount) : grossOf(q) * (1 - (num(q.discount_pct) / 100)));
const isConverted = (q, orderQuoteIds) => orderQuoteIds.has(q.id) || ['won', 'accepted'].includes(String(q.status || '').toLowerCase());
const isSent = (q) => ['sent', 'viewed'].includes(String(q.status || '').toLowerCase());
function approvalLabel(q) {
  const s = q.approval_status || 'not_required';
  if (s === 'pending') return `Pending (${TIER_LABEL[q.current_approver_tier || q.required_approver_tier] || 'Approver'})`;
  if (s === 'approved') return q.manager_revised_tier && Number(q.manager_revised_version) === Number(q.version_number) ? 'Approved (revised)' : 'Approved';
  if (s === 'rejected') return 'Rejected';
  if (s === 'clarification_requested') return 'Clarification requested';
  return 'Not Required';
}
function tabOf(q, orderQuoteIds, hv = null) {
  const t = new Set(['all']);
  if (hv && grossOf(q) >= hv) t.add('high_value');
  if (LOST.includes(String(q.status || '').toLowerCase())) t.add('lost');
  if (q.approval_status === 'pending') t.add('pending');
  if (q.approval_status === 'approved') t.add('approved');
  if (q.approval_status === 'rejected') t.add('rejected');
  if (isSent(q)) t.add('sent');
  if (isConverted(q, orderQuoteIds)) t.add('converted');
  return t;
}

function scopedRows(user) {
  const { quotationVisible } = quoteRoutes();
  const rows = db.prepare(`SELECT q.*, l.name AS lead_name, l.company AS lead_company, l.state AS lead_state, l.branch AS lead_branch,
      l.city AS lead_city, l.owner_id AS lead_owner_id, l.product AS lead_product
    FROM quotations q JOIN leads l ON l.id = q.lead_id ORDER BY q.created_at DESC`).all();
  const leadCache = new Map();
  return rows.filter((q) => {
    let lead = leadCache.get(q.lead_id);
    if (!lead) { lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id); leadCache.set(q.lead_id, lead); }
    return quotationVisible(lead, user);
  }).map((q) => ({ q, lead: leadCache.get(q.lead_id) }));
}

function buildQueue(user, query = {}) {
  const { approvalEligibility } = quoteRoutes();
  const today = istDay(Date.now());
  const to = isDate(query.to) ? query.to : today;
  const from = isDate(query.from) ? query.from : `${to.slice(0, 7)}-01`;
  if (from > to) fail(400, 'The start date must be before the end date');
  const fromMs = Date.parse(`${from}T00:00:00Z`) - IST; const toMs = Date.parse(`${to}T00:00:00Z`) - IST + DAY - 1;
  const span = toMs - fromMs + 1;
  const all = scopedRows(user);
  const orderQuoteIds = new Set(db.prepare('SELECT quote_id FROM orders WHERE quote_id IS NOT NULL').all().map((r) => r.quote_id));
  const names = new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [u.id, u.name]));
  const inPeriod = all.filter(({ q }) => num(q.created_at) >= fromMs && num(q.created_at) <= toMs);
  const prevCount = all.filter(({ q }) => num(q.created_at) >= fromMs - span && num(q.created_at) < fromMs).length;

  // Pending items are always shown (an approver must see every request still waiting), whatever the period.
  const pendingAll = all.filter(({ q }) => q.approval_status === 'pending');
  let escalationHours = null;
  try { escalationHours = require('./approval-sla').getApprovalSlaConfig().escalation_hours; } catch (_) {}
  const overdue = escalationHours ? pendingAll.filter(({ q }) => Date.now() - num(q.updated_at || q.created_at) > escalationHours * 3600000).length : null;

  const base = inPeriod.concat(pendingAll.filter((p) => !inPeriod.includes(p)));
  const counts = Object.fromEntries(TABS.map((t) => [t, 0]));
  const hv = highValueThreshold();
  for (const r of base) for (const t of tabOf(r.q, orderQuoteIds, hv)) counts[t] += 1;
  const n = inPeriod.length || 0;
  const kpis = {
    total: inPeriod.length, total_prev: prevCount,
    pending: pendingAll.length, pending_overdue: overdue, escalation_hours: escalationHours,
    approved: inPeriod.filter(({ q }) => q.approval_status === 'approved').length,
    rejected: inPeriod.filter(({ q }) => q.approval_status === 'rejected').length,
    sent: inPeriod.filter(({ q }) => isSent(q)).length,
    converted: inPeriod.filter(({ q }) => isConverted(q, orderQuoteIds)).length,
  };
  for (const k of ['approved', 'rejected', 'sent', 'converted']) kpis[`${k}_pct`] = n ? Math.round((kpis[k] / n) * 100) : null;

  // Filters
  const tab = TABS.includes(query.tab) ? query.tab : 'all';
  const search = String(query.search || '').trim().toLowerCase();
  let list = base.filter((r) => tabOf(r.q, orderQuoteIds, hv).has(tab));
  if (query.branch) list = list.filter(({ lead }) => [lead.branch, lead.city].some((v) => String(v || '').toLowerCase() === String(query.branch).toLowerCase()));
  if (query.status) list = list.filter(({ q }) => String(q.status || '') === query.status);
  if (query.approval) list = list.filter(({ q }) => String(q.approval_status || 'not_required') === query.approval);
  if (query.assigned) list = list.filter(({ lead, q }) => Number(lead.owner_id || q.created_by) === Number(query.assigned));
  if (search) list = list.filter(({ q, lead }) => [q.id, q.lead_id, q.item, lead.company, lead.name, lead.phone].some((v) => String(v || '').toLowerCase().includes(search)));
  list.sort((a, b) => (b.q.approval_status === 'pending') - (a.q.approval_status === 'pending') || num(b.q.created_at) - num(a.q.created_at));
  const perPage = Math.min(50, Math.max(5, parseInt(query.per_page, 10) || 10));
  const pages = Math.max(1, Math.ceil(list.length / perPage));
  const page = Math.min(pages, Math.max(1, parseInt(query.page, 10) || 1));

  const row = ({ q, lead }) => {
    const elig = approvalEligibility(q, lead, user);
    return {
      id: q.id, created_at: q.created_at, customer: lead.company || lead.name || lead.id, enquiry_id: q.lead_id,
      product: q.item || lead.product || '', value: grossOf(q), discount_pct: num(q.discount_pct), final_value: finalOf(q),
      approval_status: q.approval_status || 'not_required', approval_label: approvalLabel(q), approval_reason: q.approval_reason || null,
      status: q.status, status_label: STATUS_LABEL[q.status] || q.status,
      customer_response: q.customer_response || null, customer_response_at: q.customer_response_at || null,
      assigned_to: names.get(lead.owner_id) || names.get(q.created_by) || '—', created_by: q.created_by,
      branch: lead.city || lead.branch || '', can_decide: elig.can_decide, can_approve: elig.can_approve, decide_note: elig.reason, can_recommend: !!elig.can_recommend,
    };
  };
  const items = list.slice((page - 1) * perPage, page * perPage).map(row);

  // What Sales Engineers see: their latest decided / pending quotations with reviewer remarks (team view for managers).
  const seView = all.filter(({ q }) => ['pending', 'approved', 'rejected', 'clarification_requested'].includes(q.approval_status))
    .slice(0, 5).map(row);
  // Decision notifications sent to the team (existing notification system).
  const teamIds = [...new Set(all.map(({ lead, q }) => lead.owner_id || q.created_by).filter(Boolean))];
  const notices = teamIds.length ? db.prepare(`SELECT n.title, n.message, n.sent_at, n.user_id, n.entity_id FROM notifications n
      WHERE n.type = 'quotation_event' AND (n.entity_id LIKE '%:approved:%' OR n.entity_id LIKE '%:rejected:%' OR n.entity_id LIKE '%:approved' OR n.entity_id LIKE '%:rejected')
        AND n.user_id IN (${teamIds.map(() => '?').join(',')}) ORDER BY n.sent_at DESC LIMIT 4`).all(...teamIds)
    .map((x) => ({ title: x.title, message: x.message, at: x.sent_at, to: names.get(x.user_id) || '', kind: /:rejected/.test(x.entity_id) ? 'rejected' : 'approved' })) : [];

  const branches = [...new Set(all.map(({ lead }) => lead.city || lead.branch).filter(Boolean))].sort();
  const people = teamIds.map((id) => ({ id, name: names.get(id) || `User ${id}` })).sort((a, b) => a.name.localeCompare(b.name));
  const states = [...new Set(all.map(({ lead }) => lead.state).filter(Boolean))].sort();

  return {
    period: { from, to }, scope_label: states.length === 1 ? states[0] : 'All states', kpis, counts, tab, high_value_threshold: hv,
    page, pages, per_page: perPage, total_items: list.length, items,
    sales_engineer_view: seView, notifications: notices,
    options: { branches, people, statuses: Object.keys(STATUS_LABEL), approvals: ['pending', 'approved', 'rejected', 'clarification_requested', 'not_required'] },
  };
}

// 4 Dec 2026 (owner's testing sheet): "Edit & send back" for State Head / Branch Head (services/quotation-manager-revision.js).
function reviseInfo(q, lead, user) {
  const mr = require('./quotation-manager-revision'); mr.ensureColumns();
  const fresh = db.prepare('SELECT * FROM quotations WHERE id = ?').get(q.id) || q;
  const block = mr.blockReason(fresh, lead, user);
  const names = fresh.manager_revised_by ? (db.prepare('SELECT name FROM users WHERE id = ?').get(fresh.manager_revised_by) || {}).name : null;
  return {
    can_revise: !block, revise_note: block,
    revised_label: mr.revisedLabel(fresh), revised_by_name: names || null, revised_at: fresh.manager_revised_at || null, revised_note: fresh.manager_revised_note || null,
    sent_by_name: (db.prepare('SELECT name, tier FROM users WHERE id = ?').get(fresh.created_by) || {}).name || null,
    edit_lines: block ? [] : mr.currentLines(fresh).map((l, i) => ({ line_number: l.line_number || i + 1, item_name: l.item_name, quantity: Number(l.quantity) || 1,
      unit_price: Number(l.unit_price) || 0, discount_pct: Number(l.discount_pct) || 0, gst_pct: l.gst_pct ?? 18, price_list: !!(l.price_list_item_id || l.product_code) })),
  };
}
function buildDetail(user, id) {
  const { quotationVisible, sanitizeQuotationForUser, approvalEligibility } = quoteRoutes();
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(id);
  if (!q) fail(404, 'Quotation not found');
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id);
  if (!quotationVisible(lead, user)) fail(403, 'This quotation is outside your access scope');
  const safe = sanitizeQuotationForUser(q, user);
  const names = new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [u.id, u.name]));
  const history = db.prepare('SELECT action, actor_name, actor_tier, requested_discount_pct, approved_discount_pct, remarks, version_number, escalated_to_tier, created_at FROM quotation_discount_approvals WHERE quotation_id = ? ORDER BY created_at ASC, id ASC').all(q.id);
  const files = db.prepare('SELECT id, original_name, uploaded_by, created_at, version_number FROM quotation_files WHERE quotation_id = ? ORDER BY created_at DESC').all(q.id)
    .map((f) => ({ ...f, version_number: f.version_number || Number(q.version_number) || 1, uploaded_by_name: names.get(f.uploaded_by) || '', download_url: `/api/quotations/${encodeURIComponent(q.id)}/files/${f.id}/download` }));
  const elig = approvalEligibility(q, lead, user);
  const validDays = q.valid_till ? Math.round((Date.parse(String(q.valid_till).slice(0, 10)) - Date.parse(istDay(q.created_at))) / DAY) : null;
  return {
    id: q.id, enquiry_id: q.lead_id, created_at: q.created_at, version_number: Number(q.version_number) || 1,
    customer: lead.company || lead.name || lead.id, product: q.item || lead.product || '',
    value: grossOf(q), discount_pct: num(q.discount_pct), discount_amount: num(q.discount_amount) || Math.max(0, grossOf(q) - finalOf(q)),
    final_value: finalOf(q), gst_amount: num(q.gst_amount), total_amount: num(q.total_amount) || null, discount_reason: q.discount_reason || null,
    valid_till: q.valid_till || null, validity_days: Number.isFinite(validDays) ? validDays : null,
    assigned_to: names.get(lead.owner_id) || names.get(q.created_by) || '—', created_by_name: names.get(q.created_by) || '—',
    status: q.status, status_label: STATUS_LABEL[q.status] || q.status, approval_status: q.approval_status || 'not_required', approval_label: approvalLabel(q),
    approval_reason: q.approval_reason || null, required_approver: TIER_LABEL[q.required_approver_tier] || null, current_approver: TIER_LABEL[q.current_approver_tier || q.required_approver_tier] || null,
    items: (safe.items || []).map((i) => ({ item_name: i.item_name, quantity: i.quantity, unit_price: i.unit_price, gross_amount: i.gross_amount, discount_pct: i.discount_pct, net_amount: i.net_amount, ...(i.margin_pct !== undefined && i.margin_pct !== null ? { margin_pct: i.margin_pct } : {}) })),
    history, files, pdf_url: `/api/quotations/${encodeURIComponent(q.id)}/pdf`,
    can_decide: elig.can_decide, can_approve: elig.can_approve, decide_note: elig.reason, can_recommend: !!elig.can_recommend, approver_max_discount_pct: elig.approver_max_discount_pct ?? null,
    ...reviseInfo(q, lead, user),
  };
}

module.exports = { buildQueue, buildDetail, highValueThreshold };
