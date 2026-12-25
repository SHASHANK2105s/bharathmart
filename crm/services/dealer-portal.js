'use strict';

/**
 * Dealer / Distributor portal (spec 2.18; first version 25 Oct 2026, completed 4 Dec 2026).
 *
 * Isolation (spec s16): every function starts from me(user) - the signed-in user's own dealership (users.dealer_id,
 * re-read from the database on every request by middleware/auth.js, which also refuses a pending / suspended /
 * inactive dealership). Every record id that arrives from the browser is re-checked against that dealership:
 *   enquiries   leads.dealer_id = dealer, or an explicit Super Admin share (dealer_shares)
 *   customers   grouped from those enquiries (no separate customer table exists; nothing new is created)
 *   quotations  of those enquiries, only once released to the customer and approved; never drafts
 *   orders      of those enquiries;  service tickets  of those enquiries or raised by the dealership
 *   documents   dealer_files marked dealer-visible, the dealership's own uploads, released quotation PDFs and
 *               order confirmations of its own orders
 * middleware/dealer-firewall.js keeps dealer logins out of every internal API (only this portal, sign-in and their
 * own notifications are reachable), so a dealer never reads /api/leads, /api/quotations, /api/orders, ...
 *
 * Never returned: purchase cost, unit cost, margin, discount authority / approval comments, internal notes, call
 * notes, the internal owner of an enquiry or customer, other dealers' records, stock levels or valuation.
 *
 * Dealer actions never change an internal record directly: requests for an update, corrections, quotation revisions,
 * order changes, clarifications, delivery confirmations / issues and reopening requests are dealer_messages linked to
 * the record, answered by Technopac (services/dealer-admin.js). Enquiries are created through the existing
 * POST /api/leads handler (routes/dealer-portal.js forwards to it), service tickets through createComplaintRecord.
 */

const crypto = require('crypto');
const db = require('../db');

const DEALER_TIERS = ['dealer', 'dealer_partner'];
const CUSTOMER_QUOTE_STATUSES = ['sent', 'viewed', 'accepted', 'won', 'rejected', 'expired', 'revised'];
const REQUEST_TYPES = { quotation: 'Quotation', spare_parts: 'Spare parts', service: 'Service visit', warranty: 'Warranty claim', amc: 'AMC enquiry' };
const ISSUE_CATEGORIES = { breakdown: 'Machine breakdown', technical: 'Technical issue', maintenance: 'Maintenance', spares: 'Spare parts requirement', installation: 'Installation support', warranty: 'Warranty claim', delivery: 'Delivery issue', other: 'Other' };
const PRIORITY = { low: 'low', normal: 'normal', high: 'high', urgent: 'urgent' };
const SPARE_STATUS = { submitted: 'Submitted', under_review: 'Under review', stock_checked: 'Stock checked', quoted: 'Quotation / approval prepared', approved: 'Approved', dispatched: 'Dispatched', rejected: 'Not possible', closed: 'Closed' };
const MSG_KINDS = { message: 'Message', update_request: 'Update requested', clarification: 'Clarification', correction: 'Correction request', additional_info: 'Additional information', revision: 'Revision request',
  feedback: 'Customer feedback', acknowledged: 'Quotation acknowledged', change_request: 'Order change request', delivery_confirmed: 'Delivery confirmed by the dealer (before 23 Dec 2026)', delivery_ack: 'Customer delivery acknowledged by the dealer', delivery_issue: 'Delivery issue',
  reopen: 'Reopening request', info_request: 'Information requested by Technopac', reply: 'Reply from Technopac' };
const ENTITY_TYPES = ['enquiry', 'customer', 'quotation', 'order', 'service', 'spare', 'profile', 'general'];
// 23 Dec 2026 (owner decision G): a delivery issue names its category; the category decides who is told and may answer
// (messageResponders). The assigned Sales Engineer is always told.
const DELIVERY_ISSUES = { damaged: 'Damaged machine or goods', missing_components: 'Missing components / accessories', wrong_machine: 'Wrong machine or model', delay: 'Delivery delayed',
  transport_docs: 'Transport documents (LR / e-way bill) missing or wrong', missing_invoice: 'Invoice missing or wrong', other: 'Other delivery issue' };
const DEFAULT_PERMS = { show_prices: true, show_order_value: false, show_transporter: true, allow_service: true, allow_spares: true, allow_amc: true, allow_quote_ack: true,
  // 12 Dec 2026 (spec 2.18 audit): request types, approval progress, communications and documents are on by default; every
  // financial view (invoices, invoice copy, payment status, amounts) is OFF until the Super Admin authorises the dealership.
  allow_quote_request: true, allow_spare_quote: true, allow_warranty: true, show_approval_progress: true, show_communications: true, allow_tech_docs: true,
  show_invoices: false, allow_invoice_pdf: false, show_payment_status: false, show_payment_amounts: false,
  // 12 Dec 2026 (dealer panel completion): the internal owner stays hidden unless the Super Admin turns this on (spec s16);
  // reports can be downloaded as CSV; the product catalogue can be switched off per dealer.
  show_engineer_name: true, allow_export: true, show_catalogue: true,
  // 12 Dec 2026 (final corrections): the actual assigned engineer's name is shown by default (owner decision); quotation
  // access and the quotation PDF can each be switched off by the Super Admin.
  show_quotations: true, allow_quote_pdf: true,
  // 23 Dec 2026 (dealer brief E): the engineer's official contact (business phone, work e-mail) only when the Super Admin allows it.
  show_engineer_contact: false,
  // 23 Dec 2026 (owner decision H): customer-facing documents in Dealer > Documents, each switchable by the Super Admin -
  // the dispatch document (LR / e-way bill) of a dispatched order, and the service report once the Service Manager approved it.
  share_dispatch_docs: true, share_service_reports: true };
const DAY = 86400000; const IST = 5.5 * 3600000;
const fail = (status, message, code, extra) => { const e = new Error(message); e.status = status; if (code) e.code = code; e.extra = { ...(code ? { code } : {}), ...(extra || {}) }; throw e; };
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const txt = (v, max = 500) => String(v == null ? '' : v).trim().slice(0, max);
const low = (v) => String(v == null ? '' : v).trim().toLowerCase();
const digits = (v) => String(v == null ? '' : v).replace(/\D/g, '').slice(-10);
const istDay = (ms = Date.now()) => new Date(Number(ms) + IST).toISOString().slice(0, 10);
const audit = (uid, action, type, id, details) => { try { require('../routes/audit-log').audit(uid, action, type, String(id), details || {}); } catch (_) { /* never blocks */ } };

/* ------------------------------------------------------------------ schema */
let ready = false;
function addCols(table, defs) { let cols; try { cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name); } catch (_) { return; } if (!cols.length) return; for (const [c, d] of defs) if (!cols.includes(c)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${c} ${d}`); }
function ensureSchema() {
  if (ready) return;
  db.exec(`CREATE TABLE IF NOT EXISTS dealer_requests (
    id TEXT PRIMARY KEY, dealer_id TEXT NOT NULL, lead_id TEXT, type TEXT NOT NULL, product TEXT, quantity INTEGER, machine_serial TEXT,
    details TEXT NOT NULL, service_complaint_id TEXT, requested_by INTEGER NOT NULL, requested_at INTEGER NOT NULL)`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_dealer_requests_dealer ON dealer_requests(dealer_id, requested_at)');
  db.exec(`
    CREATE TABLE IF NOT EXISTS dealer_enquiry_details (lead_id TEXT PRIMARY KEY, dealer_id TEXT NOT NULL, contact_person TEXT, address TEXT, industry TEXT, product_category TEXT, machine_type TEXT,
      application TEXT, capacity TEXT, quantity INTEGER, timeline TEXT, budget TEXT, description TEXT, requirements TEXT, registered_by INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS dealer_enquiry_claims (id TEXT PRIMARY KEY, dealer_id TEXT NOT NULL, payload TEXT NOT NULL, matched_lead_id TEXT, matched_on TEXT, status TEXT NOT NULL DEFAULT 'pending',
      decided_by INTEGER, decided_at INTEGER, decision_note TEXT, created_by INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS dealer_shares (dealer_id TEXT NOT NULL, lead_id TEXT NOT NULL, granted_by INTEGER NOT NULL, reason TEXT, created_at INTEGER NOT NULL, PRIMARY KEY (dealer_id, lead_id));
    CREATE TABLE IF NOT EXISTS dealer_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, dealer_id TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT, kind TEXT NOT NULL, body TEXT NOT NULL,
      from_dealer INTEGER NOT NULL DEFAULT 1, author_id INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'open', parent_id INTEGER, created_at INTEGER NOT NULL, answered_by INTEGER, answered_at INTEGER);
    CREATE INDEX IF NOT EXISTS idx_dealer_messages_dealer ON dealer_messages(dealer_id, entity_type, entity_id);
    CREATE TABLE IF NOT EXISTS dealer_uploads (id INTEGER PRIMARY KEY AUTOINCREMENT, dealer_id TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT, category TEXT, original_name TEXT, path TEXT NOT NULL,
      mime TEXT, size INTEGER, uploaded_by INTEGER NOT NULL, uploaded_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS dealer_profile_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, dealer_id TEXT NOT NULL, changes TEXT NOT NULL, reason TEXT, status TEXT NOT NULL DEFAULT 'pending',
      requested_by INTEGER NOT NULL, created_at INTEGER NOT NULL, decided_by INTEGER, decided_at INTEGER, decision_note TEXT);
    CREATE TABLE IF NOT EXISTS dealer_announcements (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, body TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'circular', target TEXT NOT NULL DEFAULT '{"all":true}',
      status TEXT NOT NULL DEFAULT 'published', publish_at INTEGER, expires_at INTEGER, file_path TEXT, file_name TEXT, file_mime TEXT, created_by INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER);
    CREATE TABLE IF NOT EXISTS dealer_watch (dealer_id TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, state TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (dealer_id, entity_type, entity_id));
  `);
  addCols('dealer_requests', [['category', 'TEXT'], ['priority', 'TEXT'], ['part_name', 'TEXT'], ['part_number', 'TEXT'], ['urgency', 'TEXT'], ['customer', 'TEXT'], ['status', 'TEXT'], ['status_note', 'TEXT'],
    ['status_by', 'INTEGER'], ['status_at', 'INTEGER'], ['installation_date', 'TEXT'], ['contact', 'TEXT'], ['location', 'TEXT'], ['related_ticket', 'TEXT']]);
  addCols('dealers', [['legal_name', 'TEXT'], ['city', 'TEXT'], ['territory', 'TEXT'], ['category', 'TEXT']]);
  addCols('dealer_files', [['dealer_visible', 'INTEGER NOT NULL DEFAULT 1']]);
  // 23 Dec 2026: delivery issue category (owner decision G); dealer uploads: the enquiry they belong to and a content hash (owner decision H - upload once).
  addCols('dealer_messages', [['category', 'TEXT']]);
  addCols('dealer_uploads', [['lead_id', 'TEXT'], ['sha256', 'TEXT']]);
  // 19 Dec 2026 (owner decisions D-1, D-3, D-4): returning-customer link, disputed claims, one reminder / escalation per item.
  addCols('dealer_enquiry_details', [['previous_lead_id', 'TEXT'], ['repeat_reason', 'TEXT']]);
  addCols('dealer_enquiry_claims', [['dispute_reason', 'TEXT'], ['escalated_at', 'INTEGER'], ['escalated_by', 'INTEGER']]);
  addCols('dealer_messages', [['topic', 'TEXT']]); // D-2: sales / service / amc / spares - who answers
  db.exec(`CREATE TABLE IF NOT EXISTS dealer_followups (item_type TEXT NOT NULL, item_id TEXT NOT NULL, stage TEXT NOT NULL, sent_to TEXT, sent_at INTEGER NOT NULL,
    PRIMARY KEY (item_type, item_id, stage))`);
  ready = true;
}

/* ------------------------------------------------------------------ identity, permissions, scope */
function me(user) {
  ensureSchema();
  if (!user || !DEALER_TIERS.includes(user.tier) || !user.dealer_id) fail(403, 'The dealer portal is for dealer and distributor logins', 'DEALER_ONLY');
  const d = db.prepare('SELECT * FROM dealers WHERE id = ?').get(user.dealer_id);
  if (!d || d.status !== 'active') fail(403, 'Your dealership is not active', 'DEALER_INACTIVE');
  return d;
}
function portalSettings() {
  const r = db.prepare("SELECT value FROM app_settings WHERE key = 'dealer_portal_settings'").get();
  let s = {}; try { s = r ? JSON.parse(r.value) : {}; } catch (_) { s = {}; }
  return { defaults: { ...DEFAULT_PERMS, ...(s.defaults || {}) }, per_dealer: s.per_dealer || {}, mfa_required: !!s.mfa_required, rules: cleanRules(s.rules) };
}
// 19 Dec 2026 (owner decisions D-1, D-4): timings the Super Admin can change (Dealer portal admin › Settings).
//   repeat_guard_hours           the same dealer, customer and machine again within this time = an accidental double entry
//   reminders_on                 reminders and escalation for unanswered dealer items
//   remind_after_working_days    reminder to the responsible person
//   escalate_after_working_days  escalation to the State Head of the dealer's state
const DEFAULT_RULES = { repeat_guard_hours: 24, reminders_on: true, remind_after_working_days: 1, escalate_after_working_days: 2 };
function cleanRules(r = {}) {
  const int = (v, lo, hi, d) => (Number.isInteger(Number(v)) && Number(v) >= lo && Number(v) <= hi ? Number(v) : d);
  const out = { repeat_guard_hours: int(r.repeat_guard_hours, 1, 168, DEFAULT_RULES.repeat_guard_hours), reminders_on: r.reminders_on === undefined ? DEFAULT_RULES.reminders_on : !!r.reminders_on,
    remind_after_working_days: int(r.remind_after_working_days, 1, 10, DEFAULT_RULES.remind_after_working_days), escalate_after_working_days: int(r.escalate_after_working_days, 1, 15, DEFAULT_RULES.escalate_after_working_days) };
  if (out.escalate_after_working_days <= out.remind_after_working_days) out.escalate_after_working_days = out.remind_after_working_days + 1;
  return out;
}
const permsFor = (d) => { const s = portalSettings(); return { ...s.defaults, ...(s.per_dealer[d.id] || {}) }; };
const names = () => new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [u.id, u.name]));
function leadIds(d) {
  const own = db.prepare('SELECT id FROM leads WHERE dealer_id = ?').all(d.id).map((r) => r.id);
  const shared = db.prepare('SELECT lead_id FROM dealer_shares WHERE dealer_id = ?').all(d.id).map((r) => r.lead_id);
  return [...new Set([...own, ...shared])];
}
const inList = (ids) => (ids.length ? ids.map(() => '?').join(',') : "''");
function ownLead(d, id) {
  const l = db.prepare('SELECT * FROM leads WHERE id = ?').get(String(id || ''));
  if (!l || !leadIds(d).includes(l.id)) fail(404, 'Enquiry not found in your dealership', 'NOT_FOUND');
  return l;
}
function ownQuote(d, id) {
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(String(id || ''));
  // Same visibility rule as the list (quoteRows): only quotations Technopac officially sent to this dealership's customers.
  if (!q || !leadIds(d).includes(q.lead_id) || !quoteRows(d).some((x) => x.id === q.id)) fail(404, 'Quotation not found in your dealership', 'NOT_FOUND');
  return q;
}
function ownOrder(d, id) {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(String(id || ''));
  // 19 Dec 2026 (audit F5): same rule as the list - only orders Technopac has confirmed, on every path (page, documents,
  // messages, uploads, direct address).
  if (!o || !leadIds(d).includes(o.lead_id) || o.confirmation_status !== 'confirmed') fail(404, 'Order not found in your dealership', 'NOT_FOUND');
  return o;
}
function ticketIds(d) {
  const ids = leadIds(d);
  const a = ids.length ? db.prepare(`SELECT id FROM service_complaints WHERE lead_id IN (${inList(ids)})`).all(...ids).map((r) => r.id) : [];
  const b = db.prepare('SELECT service_complaint_id AS id FROM dealer_requests WHERE dealer_id = ? AND service_complaint_id IS NOT NULL').all(d.id).map((r) => r.id);
  return [...new Set([...a, ...b])];
}
function ownTicket(d, id) {
  const t = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(String(id || ''));
  if (!t || !ticketIds(d).includes(t.id)) fail(404, 'Service request not found in your dealership', 'NOT_FOUND');
  return t;
}
function ownRequest(d, id) {
  const r = db.prepare('SELECT * FROM dealer_requests WHERE id = ? AND dealer_id = ?').get(String(id || ''), d.id);
  if (!r) fail(404, 'Request not found in your dealership', 'NOT_FOUND');
  return r;
}
function ownEntity(d, type, id) {
  if (type === 'enquiry') return ownLead(d, id);
  if (type === 'customer') return customer(d, id);
  if (type === 'quotation') return ownQuote(d, id);
  if (type === 'order') return ownOrder(d, id);
  if (type === 'service') return ownTicket(d, id);
  if (type === 'spare') { const r = ownRequest(d, id); if (r.type !== 'spare_parts') fail(404, 'Request not found'); return r; }
  if (type === 'profile' || type === 'general') return d;
  fail(400, 'Unknown record type');
  return null;
}
function period(q = {}) {
  const now = Date.now(); const today = istDay(now); const start = (d) => Date.parse(`${d}T00:00:00Z`) - IST;
  const p = q.period || 'all';
  if (p === 'today') return [start(today), now + 1, p];
  if (p === 'month') return [start(`${today.slice(0, 7)}-01`), now + 1, p];
  if (p === '90d') return [now - 90 * DAY, now + 1, p];
  if (p === 'custom' && /^\d{4}-\d{2}-\d{2}$/.test(q.from || '') && /^\d{4}-\d{2}-\d{2}$/.test(q.to || '')) return [start(q.from), start(q.to) + DAY, p];
  return [0, now + 1, 'all'];
}
const inP = (ms, [a, b]) => ms != null && Number(ms) >= a && Number(ms) < b;

/* ------------------------------------------------------------------ status mapping (from the internal workflow) */
function leadStage(l, claimPending) {
  if (claimPending) return ['duplicate_check', 'Duplicate check'];
  if (l.status === 'won') return ['converted', 'Converted'];
  if (l.status === 'lost') return ['lost', 'Lost'];
  if (l.status === 'request_pending') return ['on_hold', 'On hold'];
  if (l.status === 'quoted') return ['quotation_shared', 'Quotation shared'];
  if (l.status === 'contacted') return ['qualified', 'Qualified'];
  if (l.owner_id) return ['assigned', 'Assigned to Technopac sales'];
  return ['submitted', 'Submitted, under review'];
}
const QUOTE_LABEL = { sent: 'Shared with you', viewed: 'Viewed', accepted: 'Accepted', won: 'Converted to order', rejected: 'Declined', expired: 'Expired', revised: 'Revised' };
function productionJob(orderId) {
  try { return { job: db.prepare('SELECT * FROM production_jobs WHERE order_id = ?').get(orderId), stages: db.prepare('SELECT stage, status FROM production_job_stages WHERE order_id = ?').all(orderId) }; } catch (_) { return { job: null, stages: [] }; }
}
// 23 Dec 2026 (owner decision G): delivered = the official delivery recorded by Dispatch (or installation physically
// started); the dealer's own acknowledgement never changes it (services/delivery.js).
const delivered = (d, o) => require('./delivery').isDelivered(o);
function orderSteps(d, o) {
  const { job, stages } = productionJob(o.id);
  const st = (k) => (stages.find((s) => s.stage === k) || {}).status;
  const prodStarted = (job && ['in_progress', 'completed', 'on_hold'].includes(job.status)) || ['in_progress', 'complete', 'completed'].includes(o.production_status);
  const prodDone = (job && job.status === 'completed') || ['complete', 'completed'].includes(o.production_status);
  const qcDone = st('qc') === 'done' || prodDone;
  const ready = st('dispatch_ready') === 'done' || prodDone;
  const dispatched = o.dispatch_status === 'dispatched';
  const steps = [
    ['confirmed', 'Order confirmed', o.confirmation_status === 'confirmed'], ['technical', 'Technical review', ['approved', 'completed'].includes(o.technical_approval_status) || prodStarted],
    ['awaiting', 'Awaiting production', o.confirmation_status === 'confirmed'], ['started', 'Production started', prodStarted], ['in_progress', 'Production in progress', prodStarted && (stages.some((s) => s.status === 'done') || prodDone)],
    ['qc', 'Quality inspection', qcDone], ['ready', 'Ready for dispatch', ready || dispatched], ['dispatched', 'Dispatched', dispatched], ['delivered', 'Delivered', dispatched && delivered(d, o)],
  ].map(([key, label, done]) => ({ key, label, done: !!done }));
  let current = 'Order received'; for (const s of steps) if (s.done) current = s.label;
  return { steps, current };
}
function dispatchStatus(d, o) {
  if (o.dispatch_status === 'dispatched') return delivered(d, o) ? ['delivered', 'Delivered'] : ['in_transit', 'Dispatched / in transit'];
  const { job, stages } = productionJob(o.id);
  if (o.dispatch_date && Number(o.dispatch_date) > Date.now()) return ['scheduled', 'Dispatch scheduled'];
  if ((stages.find((s) => s.stage === 'dispatch_ready') || {}).status === 'done' || (job && job.status === 'completed') || ['complete', 'completed'].includes(o.production_status)) return ['ready', 'Ready for dispatch'];
  return ['not_ready', 'Not ready'];
}
function ticketStatus(t) {
  if (t.status === 'closed') return ['closed', 'Closed'];
  if (t.status === 'resolved') return ['resolved', 'Resolved'];
  if (/part|spare/i.test(t.follow_up_reason || '')) return ['awaiting_parts', 'Awaiting parts'];
  if (t.visit_started_at && !t.check_out_at) return ['in_progress', 'In progress'];
  if (t.status === 'in_progress') return ['in_progress', 'In progress'];
  if (t.visit_scheduled_date) return ['visit_scheduled', 'Visit scheduled'];
  if (t.owner_id) return ['engineer_assigned', 'Engineer assigned'];
  if (t.forwarded_at || t.status === 'assigned') return ['under_review', 'Under review'];
  return ['submitted', 'Submitted'];
}

/* ------------------------------------------------------------------ lists */
// 19 Dec 2026 (D-3): a check escalated to the State Head is still "Duplicate check" for the dealer (no dispute detail).
const dealerClaimStatus = (s) => (s === 'disputed' ? 'pending' : s);
function claimsPending(d) { return db.prepare("SELECT * FROM dealer_enquiry_claims WHERE dealer_id = ? ORDER BY created_at DESC").all(d.id).map((c) => ({ ...c, status: dealerClaimStatus(c.status) })); }
function enquiryRows(d) {
  const ids = leadIds(d); if (!ids.length) return [];
  const det = new Map(db.prepare(`SELECT * FROM dealer_enquiry_details WHERE lead_id IN (${inList(ids)})`).all(...ids).map((x) => [x.lead_id, x]));
  return db.prepare(`SELECT * FROM leads WHERE id IN (${inList(ids)}) ORDER BY created_at DESC`).all(...ids).map((l) => {
    const [stage, label] = leadStage(l); const x = det.get(l.id) || {};
    return { id: l.id, customer: l.company || l.name, company: l.company || null, contact: x.contact_person || l.name, phone: l.phone || null, email: l.email || null, city: l.city || null, state: l.state || null,
      product: l.product || null, product_category: x.product_category || l.product || null, submitted_at: l.created_at, updated_at: Math.max(Number(l.disposition_updated_at) || 0, Number(l.assigned_at) || 0, Number(l.created_at) || 0),
      stage, stage_label: label, shared: String(l.dealer_id) !== String(d.id), lost_reason: l.status === 'lost' ? (l.disposition || null) : null,
      machine: x.machine_type || l.machine_type || null, requirement: x.description || null, engineer: engineerFor(d, l) };
  });
}
// Who is handling the enquiry, as the dealer may see it: the role by default, the person only when the Super Admin allows it.
// 19 Dec 2026 (audit F2): the order confirmation PDF states the order value, GST, payments received and the balance, so the
// dealer gets it only when both the order value and the payment amounts are allowed for the dealership.
const canOcPdf = (d) => { const p = permsFor(d); return !!(p.show_order_value && p.show_payment_amounts); };
const canQuotePdf = (d) => { const p = permsFor(d); return !!(p.show_quotations && p.show_prices && p.allow_quote_pdf); };
function engineerFor(d, l) {
  if (!l || !l.owner_id) return null;
  const p = permsFor(d);
  const base = { status: 'assigned', status_label: 'Sales Engineer assigned', assigned_at: l.assigned_at || null };
  if (!p.show_engineer_name) return { ...base, label: 'Technopac Sales Engineer' };
  // The enquiry's actual current owner (so a reassignment shows at once). 23 Dec 2026 (dealer brief E): designation, state
  // and branch are shown; the official contact (business phone and work e-mail, never a personal one) only when the
  // Super Admin allows it for the dealership (show_engineer_contact, off by default).
  const u = db.prepare('SELECT name, designation, tier, state, branch, branch_id, business_mobile_number AS phone, email FROM users WHERE id = ?').get(l.owner_id);
  if (!u) return { ...base, label: 'Technopac Sales Engineer' };
  let branch = u.branch || null; try { if (u.branch_id) branch = (db.prepare('SELECT branch_name FROM branches WHERE id = ?').get(u.branch_id) || {}).branch_name || branch; } catch (_) { /* no branch table */ }
  const TITLE = { sales_engineer: 'Sales Engineer', sales_executive: 'Sales Executive', sales_manager: 'Sales Manager', branch_head: 'Branch Head', state_head: 'State Head', sales_head: 'Sales Head' };
  return { ...base, label: u.name, name: u.name, designation: txt(u.designation, 60) || TITLE[u.tier] || 'Sales Engineer', state: u.state || null, branch,
    ...(p.show_engineer_contact ? { phone: u.phone || null, email: u.email || null } : {}) };
}
const AWAITING = { status: 'awaiting', status_label: 'Awaiting Sales Engineer assignment' };
// Customer-facing progress of one enquiry from real records only; steps that did not happen are left out, not faked.
function enquiryTimeline(d, l) {
  const ev = [['registered', 'Enquiry registered', l.created_at]];
  if (l.assigned_at || l.owner_id) ev.push(['assigned', 'Assigned to a Technopac Sales Engineer', l.assigned_at || null]);
  if (l.first_contacted_at) ev.push(['contacted', 'Customer contacted', l.first_contacted_at]);
  try { const t = db.prepare('SELECT MIN(created_at) AS at FROM technical_data WHERE lead_id = ?').get(l.id); if (t && t.at) ev.push(['requirements', 'Requirements collected', t.at]); } catch (_) { /* no requirement sheets */ }
  const qs = quoteRows(d).filter((q) => q.lead_id === l.id).sort((a, b) => Number(a.sent_at) - Number(b.sent_at));
  // 12 Dec 2026 (spec 2.18 "track approval status"): customer-facing progress only - no discount requests, approval limits,
  // approvers or internal comments. Shown when the Super Admin's "approval status" switch is on (default on).
  if (permsFor(d).show_approval_progress) {
    const rq = db.prepare("SELECT MIN(requested_at) AS at FROM dealer_requests WHERE dealer_id = ? AND lead_id = ? AND type = 'quotation'").get(d.id, l.id);
    if (rq && rq.at) ev.push(['quote_requested', 'Quotation requested by your dealership', rq.at]);
    if (!qs.length) { const iq = db.prepare("SELECT MIN(created_at) AS at FROM quotations WHERE lead_id = ? AND COALESCE(status,'') NOT IN ('cancelled','superseded')").get(l.id); if (iq && iq.at) ev.push(['quote_preparing', 'Quotation being prepared by Technopac', iq.at]); }
    const po = db.prepare("SELECT MIN(order_date) AS at FROM orders WHERE lead_id = ? AND COALESCE(confirmation_status,'') != 'confirmed'").get(l.id);
    if (po && po.at && !orderRows(d).some((o) => o.lead_id === l.id)) ev.push(['po_received', 'Purchase order received · awaiting Technopac confirmation', po.at]);
  }
  if (qs.length) ev.push(['quotation', 'Quotation sent', qs[0].sent_at]);
  if (qs.length > 1) ev.push(['revised', `Revised quotation sent (version ${qs[qs.length - 1].version})`, qs[qs.length - 1].sent_at]);
  const os = orderRows(d).filter((o) => o.lead_id === l.id);
  if (os.length) ev.push(['order', 'Order confirmed', os[0].order_date]);
  if (l.status === 'lost') ev.push(['closed', 'Closed – not successful', l.disposition_updated_at || null]);
  if (l.status === 'request_pending') ev.push(['on_hold', 'On hold with Technopac', l.disposition_updated_at || null]);
  const done = ev.map(([key, label, at]) => ({ key, label, at: at || null, done: true }));
  // The next normal step is shown as "next" while the enquiry is still open.
  const NEXT = [['assigned', 'Assigned to a Technopac Sales Engineer'], ['contacted', 'Customer contacted'], ['requirements', 'Requirements collected'], ['quotation', 'Quotation sent'], ['order', 'Order confirmed']];
  if (!['lost', 'won'].includes(l.status) && !os.length) { const nx = NEXT.find(([k]) => !done.some((x) => x.key === k)); if (nx) done.push({ key: nx[0], label: nx[1], at: null, done: false }); }
  return done;
}
// What the dealer sees of a quotation is what Technopac officially sent (12 Dec 2026 acceptance fix). Quotations are
// revised in place (same id, version + 1, the old version archived in quotation_revisions), so:
//  - a quotation is visible once it has a successful send record (quotation_sends: sent / shared_manually), or, for older
//    records without send rows, when its status is a customer status and its approval is complete;
//  - when the current row was revised after the last successful send, the dealer keeps seeing the version that was sent
//    (from the archive) and the unsent revision stays internal - no new prices, no PDF of the unsent version.
function quoteRows(d) {
  const ids = leadIds(d); if (!ids.length) return [];
  const perms = permsFor(d);
  if (!perms.show_quotations) return []; // quotation access switched off: no list, count, detail, document or report rows
  const ph = CUSTOMER_QUOTE_STATUSES.map(() => '?').join(',');
  const all = db.prepare(`SELECT q.*, l.company, l.name FROM quotations q JOIN leads l ON l.id = q.lead_id WHERE q.lead_id IN (${inList(ids)}) ORDER BY q.created_at DESC`).all(...ids);
  let sends = new Map();
  try {
    if (all.length) sends = new Map(db.prepare(`SELECT quotation_id, MAX(created_at) AS at, COUNT(*) AS n FROM quotation_sends WHERE delivery_status IN ('sent','shared_manually') AND quotation_id IN (${all.map(() => '?').join(',')}) GROUP BY quotation_id`).all(...all.map((q) => q.id)).map((r) => [r.quotation_id, r]));
  } catch (_) { sends = new Map(); }
  // 'unconfirmed' is the default of send rows written before delivery tracking existed: those quotations use the status rule.
  const hasSendRows = (qid) => { try { return !!db.prepare("SELECT 1 FROM quotation_sends WHERE quotation_id = ? AND COALESCE(delivery_status, 'unconfirmed') != 'unconfirmed' LIMIT 1").get(qid); } catch (_) { return false; } };
  const out = [];
  for (const q of all) {
    const sent = sends.get(q.id);
    const legacyVisible = CUSTOMER_QUOTE_STATUSES.includes(q.status) && ['approved', 'not_required'].includes(q.approval_status || 'not_required');
    if (!sent && !(legacyVisible && !hasSendRows(q.id))) continue; // never sent successfully: draft, pending, approved-but-unsent, failed send
    let v = q; let pendingRevision = false;
    if (sent) {
      let arch = null; try { arch = db.prepare('SELECT * FROM quotation_revisions WHERE quotation_id = ? AND created_at > ? ORDER BY created_at ASC, id ASC LIMIT 1').get(q.id, sent.at); } catch (_) { arch = null; }
      if (arch) { v = { ...q, ...Object.fromEntries(Object.entries(arch).filter(([k, x]) => x !== null && !['id', 'quotation_id', 'created_at', 'created_by', 'approval_status'].includes(k))) }; pendingRevision = true; }
    }
    const status = pendingRevision ? 'sent' : (CUSTOMER_QUOTE_STATUSES.includes(q.status) ? q.status : 'sent');
    out.push({ id: q.id, lead_id: q.lead_id, customer: q.company || q.name, item: v.item, status, status_label: QUOTE_LABEL[status] || status, version: v.version_number || 1,
      price: perms.show_prices ? (v.total_amount != null ? num(v.total_amount) : num(v.amount) || null) : null, price_before_gst: perms.show_prices && v.net_amount != null ? num(v.net_amount) : null, gst: perms.show_prices && v.gst_amount != null ? num(v.gst_amount) : null,
      valid_till: v.valid_till || null, sent_at: sent ? sent.at : q.created_at, sends: sent ? sent.n : 0, customer_response: q.customer_response || null, superseded: q.status === 'revised',
      revision_in_progress: pendingRevision, pdf: canQuotePdf(d) && !pendingRevision ? `/api/dealer-portal/documents/quote-${q.id}` : null,
      acknowledged: !!db.prepare("SELECT id FROM dealer_messages WHERE dealer_id = ? AND entity_type = 'quotation' AND entity_id = ? AND kind = 'acknowledged'").get(d.id, q.id) });
  }
  return out;
}
function orderRows(d) {
  const ids = leadIds(d); if (!ids.length) return [];
  const perms = permsFor(d);
  let summary = null; try { summary = require('../routes/accounts').orderPaymentSummary; } catch (_) { summary = null; }
  // Only orders Technopac has confirmed: a PO waiting for confirmation is not shown as "Order Confirmed" (12 Dec 2026).
  return db.prepare(`SELECT o.*, l.company, l.name FROM orders o JOIN leads l ON l.id = o.lead_id WHERE o.lead_id IN (${inList(ids)}) AND o.confirmation_status = 'confirmed' ORDER BY o.order_date DESC`).all(...ids).map((o) => {
    let pay = null; if (summary) { try { const p = summary(o); pay = p.status === 'paid' ? 'Paid' : p.status === 'partial' ? 'Part paid' : 'Payment pending'; } catch (_) { pay = null; } }
    const prog = orderSteps(d, o); const [ds, dl] = dispatchStatus(d, o);
    return { id: o.id, lead_id: o.lead_id, quote_id: o.quote_id || null, customer: o.company || o.name, item: o.item, quantity: o.quantity || 1, order_date: o.order_date, stage: o.stage, progress: prog.current,
      value: perms.show_order_value ? (o.total_amount != null ? num(o.total_amount) : num(o.amount) || null) : null, expected_delivery: o.agreed_delivery_date || null,
      dispatch: o.dispatch_status === 'dispatched' ? { date: o.dispatch_date || null, carrier: perms.show_transporter ? (o.dispatch_carrier || null) : null, reference: o.dispatch_reference || null } : null,
      dispatch_status: ds, dispatch_label: dl, installation: o.installation_status || 'pending', installation_date: o.installation_scheduled_date || null,
      // 19 Dec 2026 (audit F1): the payment label is financial information - only when the Super Admin allows it.
      payment_status: perms.show_payment_status ? pay : null,
      // 23 Dec 2026 (owner decision G): the official delivery date (Technopac's record) and the dealer's own acknowledgement.
      delivered_on: (() => { const i = require('./delivery').info(o); return i.delivered ? i.at : null; })(),
      acknowledged_at: (db.prepare("SELECT MIN(created_at) t FROM dealer_messages WHERE dealer_id = ? AND entity_type = 'order' AND entity_id = ? AND kind IN ('delivery_ack','delivery_confirmed')").get(d.id, o.id) || {}).t || null };
  });
}
function serviceRows(d) {
  const ids = ticketIds(d); if (!ids.length) return [];
  return db.prepare(`SELECT * FROM service_complaints WHERE id IN (${inList(ids)}) ORDER BY created_at DESC`).all(...ids).map((t) => {
    const [s, label] = ticketStatus(t); const req = db.prepare('SELECT * FROM dealer_requests WHERE service_complaint_id = ? AND dealer_id = ?').get(t.id, d.id) || {};
    return { id: t.id, customer: t.company || t.name, product: t.product, machine_serial: t.machine_serial_number || null, category: ISSUE_CATEGORIES[req.category || t.complaint_category] || req.category || null,
      priority: t.priority, status: s, status_label: label, visit_date: t.visit_scheduled_date || null, submitted_at: t.created_at, resolved_at: t.resolved_at || null, request_id: req.id || null };
  });
}
function requestRows(d) {
  const nm = names();
  return db.prepare('SELECT * FROM dealer_requests WHERE dealer_id = ? ORDER BY requested_at DESC').all(d.id).map((r) => {
    let status = r.type === 'spare_parts' ? (SPARE_STATUS[r.status || 'submitted']) : 'With Technopac'; let detail = r.status_note || null;
    if (r.service_complaint_id) {
      const c = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(r.service_complaint_id);
      if (c) { const [, label] = ticketStatus(c); status = c.status === 'new' && !c.owner_id ? 'Registered with the Service Desk' : label; detail = c.owner_id ? `Engineer ${nm.get(c.owner_id) || ''}${c.visit_scheduled_date ? `, visit ${c.visit_scheduled_date}` : ''}`.trim() : null; }
    } else if (r.type === 'quotation' && r.lead_id) {
      const t = quoteRequestTrack(d, r); status = t.label; detail = t.detail;
    }
    return { id: r.id, type: r.type, type_label: REQUEST_TYPES[r.type] || r.type, lead_id: r.lead_id, customer: r.customer || null, product: r.product, quantity: r.quantity, machine_serial: r.machine_serial,
      part_name: r.part_name || null, part_number: r.part_number || null, urgency: r.urgency || null, details: r.details, ticket: r.service_complaint_id || r.related_ticket || null, requested_at: r.requested_at,
      status, status_key: r.status || null, status_detail: detail, status_at: r.status_at || null,
      quote_requested: r.type === 'spare_parts' && r.category === 'quote', quote: r.type === 'spare_parts' && r.category === 'quote' ? spareQuoteTrack(d, r) : null };
  });
}
function documentRows(d) {
  const out = [];
  try {
    for (const f of db.prepare('SELECT id, original_name, file_type, uploaded_at FROM dealer_files WHERE dealer_id = ? AND COALESCE(dealer_visible, 1) = 1 ORDER BY uploaded_at DESC').all(d.id)) {
      out.push({ key: `file-${f.id}`, name: f.original_name, kind: f.file_type || 'Shared by Technopac', related: null, shared_at: f.uploaded_at, url: `/api/dealer-portal/documents/file-${f.id}` });
    }
  } catch (_) { /* table differs */ }
  for (const q of quoteRows(d)) if (q.pdf) out.push({ key: `quote-${q.id}`, name: `Quotation ${q.id} (v${q.version})`, kind: 'Approved quotation', related: q.lead_id, shared_at: q.sent_at, url: `/api/dealer-portal/documents/quote-${q.id}` });
  try {
    const ids = canOcPdf(d) ? orderRows(d).map((o) => o.id) : [];
    if (ids.length) for (const c of db.prepare(`SELECT * FROM order_confirmations WHERE order_id IN (${inList(ids)}) ORDER BY id DESC`).all(...ids)) out.push({ key: `oc-${c.id}`, name: `Order confirmation ${c.order_id}${c.version ? ` v${c.version}` : ''}`, kind: 'Order confirmation', related: c.order_id, shared_at: c.sent_at || c.created_at, url: `/api/dealer-portal/documents/oc-${c.id}` });
  } catch (_) { /* no confirmations yet */ }
  // 23 Dec 2026 (owner decision H): customer-facing documents of the dealership's own records, each behind its Super Admin
  // switch - dispatch document of a dispatched order, the approved service report, and the tax invoice copy (only when
  // invoices are shared; same permission as the Invoices tab).
  const p = permsFor(d);
  if (p.share_dispatch_docs) {
    for (const o of orderRows(d)) {
      const f = db.prepare("SELECT dispatch_file, dispatch_date FROM orders WHERE id = ? AND dispatch_status = 'dispatched' AND dispatch_file IS NOT NULL").get(o.id);
      if (f) out.push({ key: `disp-${o.id}`, name: `Dispatch document ${o.id}`, kind: 'Dispatch document (LR / e-way bill)', related: o.id, shared_at: f.dispatch_date, url: `/api/dealer-portal/documents/disp-${encodeURIComponent(o.id)}` });
    }
  }
  if (p.share_service_reports) {
    for (const tid of ticketIds(d)) { const ap = approvedReport(tid); if (ap) out.push({ key: `srv-${tid}`, name: `Service report ${tid}${ap.version > 1 ? ` (v${ap.version})` : ''}`, kind: 'Service report (approved)', related: tid, shared_at: ap.at, url: `/api/dealer-portal/documents/srv-${encodeURIComponent(tid)}` }); }
  }
  if (p.show_invoices) { try { for (const i of invoiceRows(d)) out.push({ key: `inv-${i.id}`, name: `Tax invoice ${i.invoice_no}`, kind: 'Tax invoice', related: i.order_id, shared_at: Date.parse(i.invoice_date) || null, url: i.view_url }); } catch (_) { /* invoices not set up */ } }
  for (const u of db.prepare('SELECT * FROM dealer_uploads WHERE dealer_id = ? ORDER BY uploaded_at DESC').all(d.id)) out.push({ key: `up-${u.id}`, name: u.original_name, kind: `Uploaded by your dealership${u.category ? ` (${u.category})` : ''}`, related: `${u.entity_type} ${u.entity_id || ''}`.trim(), shared_at: u.uploaded_at, url: `/api/dealer-portal/documents/up-${u.id}` });
  return out.sort((a, b) => Number(b.shared_at || 0) - Number(a.shared_at || 0));
}
function announcementRows(d) {
  const now = Date.now();
  return db.prepare("SELECT * FROM dealer_announcements WHERE status = 'published' AND COALESCE(publish_at, 0) <= ? AND (expires_at IS NULL OR expires_at > ?) ORDER BY COALESCE(publish_at, created_at) DESC").all(now, now)
    .filter((a) => targets(a, d)).map((a) => ({ id: a.id, title: a.title, body: a.body, kind: a.kind, published_at: a.publish_at || a.created_at, file: a.file_path ? `/api/dealer-portal/announcements/${a.id}/file` : null, file_name: a.file_name || null }));
}
function targets(a, d) {
  let t = {}; try { t = JSON.parse(a.target || '{}'); } catch (_) { t = {}; }
  if (t.all) return true;
  if ((t.dealer_ids || []).map(String).includes(String(d.id))) return true;
  if ((t.states || []).map(low).includes(low(d.state))) return true;
  if ((t.territories || []).map(low).includes(low(d.territory))) return true;
  if ((t.categories || []).map(low).includes(low(d.category))) return true;
  return false;
}
function messagesFor(d, type, id) {
  if (!permsFor(d).show_communications) return []; // communication history switched off for this dealership
  const nm = names();
  return db.prepare(`SELECT * FROM dealer_messages WHERE dealer_id = ? AND entity_type = ? AND COALESCE(entity_id,'') = ? ORDER BY created_at`).all(d.id, type, String(id || ''))
    .map((m) => ({ id: m.id, kind: m.kind, kind_label: MSG_KINDS[m.kind] || m.kind, body: m.body, from_dealer: !!m.from_dealer, author: m.from_dealer ? nm.get(m.author_id) : 'Technopac', status: m.status, created_at: m.created_at }));
}

/* ------------------------------------------------------------------ dashboard */
function dashboard(user, q = {}) {
  const d = me(user); syncEvents(d);
  const p = period(q);
  const E = enquiryRows(d); const Q = quoteRows(d); const O = orderRows(d); const S = serviceRows(d); const claims = claimsPending(d).filter((c) => c.status === 'pending');
  const Ep = E.filter((e) => inP(e.submitted_at, p)); const Qp = Q.filter((x) => inP(x.sent_at, p)); const Op = O.filter((o) => inP(o.order_date, p));
  const card = (key, label, value, tab, filter, hint) => ({ key, label, value, tab, filter: filter || {}, hint });
  const cards = [
    card('enquiries', 'Total registered enquiries', Ep.length + claimListRows(d).filter((c) => inP(c.submitted_at, p)).length, 'enquiries', {}, 'Registered by your dealership'),
    card('new', 'New enquiries', Ep.filter((e) => e.stage === 'submitted').length, 'enquiries', { stage: 'submitted' }, 'Waiting for Technopac'),
    card('review', 'Enquiries under review', Ep.filter((e) => ['assigned', 'duplicate_check'].includes(e.stage)).length + claims.length, 'enquiries', { stage: 'assigned' }, 'Assigned or duplicate check'),
    card('qualified', 'Qualified enquiries', Ep.filter((e) => ['qualified', 'quotation_shared', 'converted'].includes(e.stage)).length, 'enquiries', { stage: 'qualified' }, 'Requirement confirmed'),
    card('quotes', 'Quotations received', Qp.length, 'quotations', {}, 'Released to your customers'),
    card('quotes_waiting', 'Quotations awaiting response', Qp.filter((x) => ['sent', 'viewed'].includes(x.status)).length, 'quotations', { status: 'awaiting' }, 'Not yet accepted or declined'),
    card('orders', 'Confirmed orders', Op.length, 'orders', {}, 'Orders placed'),
    card('production', 'Orders in production', O.filter((o) => ['Production started', 'Production in progress', 'Quality inspection'].includes(o.progress)).length, 'orders', { status: 'production' }, 'Being built'),
    card('dispatched', 'Orders dispatched', O.filter((o) => ['in_transit', 'delivered'].includes(o.dispatch_status) && inP(o.dispatch && o.dispatch.date, p)).length, 'dispatch', { status: 'in_transit' }, 'Left the factory'),
    card('pending_delivery', 'Pending deliveries', O.filter((o) => o.dispatch_status !== 'delivered').length, 'dispatch', { status: 'pending' }, 'Not yet delivered'),
    card('service_open', 'Open service requests', S.filter((s) => !['resolved', 'closed'].includes(s.status)).length, 'service', { status: 'open' }, 'With the Service Desk'),
  ];
  let notes = []; try { notes = db.prepare('SELECT id, title, message, sent_at, status FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 8').all(user.id); } catch (_) { notes = []; }
  const rep = d.assigned_sales_rep_id ? db.prepare('SELECT name, business_mobile_number AS phone, email FROM users WHERE id = ?').get(d.assigned_sales_rep_id) : null;
  // 12 Dec 2026 design: five summary cards and an enquiry status chart, all from the same rows as the lists they open.
  const claimsP = claims.filter((c) => inP(c.created_at, p)).length;
  const groupOf = (st) => (st === 'submitted' ? 'new' : ['assigned', 'duplicate_check', 'qualified', 'on_hold'].includes(st) ? 'in_progress' : st === 'quotation_shared' ? 'quotation' : st === 'converted' ? 'order' : 'closed');
  const chart = { new: 0, in_progress: claimsP, quotation: 0, order: 0, closed: 0 }; for (const e of Ep) chart[groupOf(e.stage)] += 1;
  const summary = [
    card('my_enquiries', 'My Enquiries', Ep.length + claimsP, 'enquiries', {}, 'Registered in this period'),
    card('in_progress', 'In Progress', chart.in_progress, 'enquiries', { stage: 'in_progress' }, 'With Technopac sales'),
    card('quotations', 'Quotations', Qp.filter((x) => !x.superseded).length, 'quotations', {}, 'Sent to your customers (latest versions)'),
    card('orders', 'Confirmed Orders', Op.length, 'orders', {}, 'Orders placed'),
    card('service_open', 'Service Requests', S.filter((s) => !['resolved', 'closed'].includes(s.status)).length, 'service', { status: 'open' }, 'Open now'),
  ];
  return { dealer: { id: d.id, name: d.name, contact: d.contact_person || null, representative: repCard(d, rep) }, period: p[2], cards, summary,
    chart: [['new', 'New', chart.new], ['in_progress', 'In Progress', chart.in_progress], ['quotation', 'Quotation Sent', chart.quotation], ['order', 'Order Confirmed', chart.order], ['closed', 'Closed', chart.closed]].map(([key, label, value]) => ({ key, label, value })),
    recent_enquiries: E.slice(0, 5), recent_quotes: Q.slice(0, 5), order_progress: O.filter((o) => o.dispatch_status !== 'delivered').slice(0, 5),
    dispatch_updates: O.filter((o) => o.dispatch).slice(0, 5), open_service: S.filter((s) => !['resolved', 'closed'].includes(s.status)).slice(0, 5), notifications: notes, announcements: announcementRows(d).slice(0, 3), perms: permsFor(d) };
}

/* ------------------------------------------------------------------ enquiries */
// 23 Dec 2026 (dealer QA DEF-07): the duplicate-check claims as enquiry rows - one definition for the list, the dashboard total and the reports.
function claimListRows(d) { return claimsPending(d).map((c) => { const x = JSON.parse(c.payload); return { id: c.id, customer: x.company || x.name, company: x.company || null, contact: x.contact_person || x.name, city: x.city || null, product_category: x.product_category || x.product || null, submitted_at: c.created_at, updated_at: c.decided_at || c.created_at, stage: c.status === 'pending' ? 'duplicate_check' : (c.status === 'accepted' ? 'linked' : 'not_accepted'), stage_label: c.status === 'pending' ? 'Duplicate check' : (c.status === 'accepted' ? 'Linked to the existing enquiry' : 'Not accepted (already with Technopac)'), claim: true, decision_note: c.decision_note || null }; }); }
// 23 Dec 2026 (Antigravity NEW-DEF-02): the dealer's representative is shown by name everywhere; the official phone and
// e-mail only when the Super Admin switch "Show engineer contact" is on (same rule as the engineer on an enquiry).
function repCard(d, rep) { if (!rep) return null; return permsFor(d).show_engineer_contact ? { name: rep.name, phone: rep.phone || null, email: rep.email || null } : { name: rep.name }; }
function enquiries(user, q = {}) {
  const d = me(user); const search = low(q.search); const p = period(q);
  let rows = enquiryRows(d).filter((e) => inP(e.submitted_at, p));
  const claims = claimListRows(d).filter((c) => inP(c.submitted_at, p));
  rows = [...claims, ...rows];
  const GROUP = { in_progress: ['assigned', 'duplicate_check', 'qualified', 'on_hold'], closed: ['lost', 'not_accepted'] };
  if (q.stage && GROUP[q.stage]) rows = rows.filter((e) => GROUP[q.stage].includes(e.stage));
  else if (q.stage) rows = rows.filter((e) => e.stage === q.stage || (q.stage === 'assigned' && e.stage === 'duplicate_check') || (q.stage === 'qualified' && ['quotation_shared', 'converted'].includes(e.stage)));
  if (search) rows = rows.filter((e) => [e.id, e.customer, e.contact, e.city, e.product_category].some((x) => low(x).includes(search)));
  return paginate(rows, q);
}
function paginate(rows, q) { const size = Math.min(Math.max(parseInt(q.size, 10) || 25, 5), 200); const page = Math.max(parseInt(q.page, 10) || 1, 1); return { total: rows.length, page, size, rows: rows.slice((page - 1) * size, page * size) }; }
function enquiry(user, id) {
  const d = me(user);
  if (String(id).startsWith('DCL-')) {
    const c = db.prepare('SELECT * FROM dealer_enquiry_claims WHERE id = ? AND dealer_id = ?').get(String(id), d.id); if (!c) fail(404, 'Enquiry not found in your dealership', 'NOT_FOUND');
    return { id: c.id, claim: true, status: dealerClaimStatus(c.status), details: JSON.parse(c.payload), decision_note: c.decision_note, submitted_at: c.created_at, messages: messagesFor(d, 'enquiry', c.id) };
  }
  const l = ownLead(d, id); const [stage, label] = leadStage(l); const x = db.prepare('SELECT * FROM dealer_enquiry_details WHERE lead_id = ?').get(l.id) || {};
  const nm = names();
  return { id: l.id, stage, stage_label: label, submitted_at: l.created_at, registered_by: nm.get(x.registered_by) || null, engineer: engineerFor(d, l), assignment: engineerFor(d, l) ? null : (['lost', 'won'].includes(l.status) ? null : AWAITING), timeline: enquiryTimeline(d, l),
    customer: { name: l.name, company: l.company, contact_person: x.contact_person || l.name, phone: l.phone, email: l.email, city: l.city, state: l.state, address: x.address || null, industry: x.industry || null },
    requirement: { product: l.product, product_category: x.product_category || null, machine_type: x.machine_type || l.machine_type || null, application: x.application || null, capacity: x.capacity || null, quantity: x.quantity || null, timeline: x.timeline || null, budget: x.budget || null, description: x.description || null, requirements: x.requirements || null },
    quotations: quoteRows(d).filter((qq) => qq.lead_id === l.id), orders: orderRows(d).filter((o) => o.lead_id === l.id), messages: messagesFor(d, 'enquiry', l.id),
    quote_requests: quoteRequestsFor(d, l.id), can_request_quote: !!permsFor(d).allow_quote_request && !['lost', 'won'].includes(l.status) && !quoteRequestsFor(d, l.id).some((x) => ['requested', 'preparing'].includes(x.key)),
    communications: !!permsFor(d).show_communications,
    uploads: db.prepare("SELECT id, original_name, category, uploaded_at FROM dealer_uploads WHERE dealer_id = ? AND entity_type = 'enquiry' AND entity_id = ?").all(d.id, l.id).map((u) => ({ ...u, url: `/api/dealer-portal/documents/up-${u.id}` })) };
}
// 12 Dec 2026: Company name is optional (owner decision); an empty company stays empty (never a made-up name).
const ENQ_REQUIRED = ['name', 'phone', 'city', 'state', 'product_category', 'description'];
function validateEnquiry(body) {
  const v = {
    name: txt(body.name || body.customer_name, 100), company: txt(body.company, 120), contact_person: txt(body.contact_person, 100), phone: txt(body.phone, 20), email: txt(body.email, 120), city: txt(body.city, 60), state: txt(body.state, 60),
    address: txt(body.address, 300), pincode: txt(body.pincode, 10), industry: txt(body.industry, 80), product_category: txt(body.product_category, 80), product: txt(body.product || body.product_category, 120), machine_type: txt(body.machine_type, 80),
    application: txt(body.application, 200), capacity: txt(body.capacity, 80), quantity: body.quantity === undefined || body.quantity === '' ? null : Number(body.quantity), timeline: txt(body.timeline, 60), budget: txt(body.budget, 60),
    description: txt(body.description, 2000), requirements: txt(body.requirements, 2000),
  };
  const missing = ENQ_REQUIRED.filter((k) => !v[k]); if (missing.length) fail(400, `Fill in: ${missing.map((k) => k.replace(/_/g, ' ')).join(', ')}`, 'MISSING_FIELDS', { fields: missing });
  if (digits(v.phone).length < 10) fail(400, 'Enter a 10-digit mobile number', 'BAD_PHONE');
  if (v.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email)) fail(400, 'Enter a valid email address', 'BAD_EMAIL');
  if (v.quantity !== null && (!Number.isSafeInteger(v.quantity) || v.quantity <= 0 || v.quantity > 1000)) fail(400, 'Quantity must be a whole number from 1 to 1000');
  for (const k of ['owner_id', 'assigned_to', 'sales_engineer_id', 'dealer_id', 'status', 'stage']) if (body[k] !== undefined && body[k] !== '' && body[k] !== null) fail(403, 'Dealers cannot choose the Technopac salesperson, dealership or stage', 'DEALER_FIELD_NOT_ALLOWED');
  return v;
}
/** Possible duplicates across the whole CRM; reveals only THAT there is a match and on what, never whose. */
function duplicateCheck(user, body = {}) {
  const d = me(user);
  const phone = digits(body.phone); const email = low(body.email); const company = low(body.company); const name = low(body.name || body.customer_name);
  // 23 Dec 2026 (dealer QA DEF-02): every match is collected, not only the first. When any matching enquiry belongs to
  // another dealer, that one is the match (ownership dispute, owner decision D-3); else this dealer's own; else the oldest.
  // The phone lookup pre-filters on the last four digits in SQL instead of reading every lead's phone into memory.
  const on = new Set(); const found = new Map();
  const hit = (field, rows) => { for (const l of rows) { on.add(field); if (!found.has(l.id)) found.set(l.id, l); } };
  if (phone.length === 10) hit('phone', db.prepare("SELECT id, phone, dealer_id, status, created_at FROM leads WHERE phone LIKE ?").all(`%${phone.slice(-4)}`).filter((l) => digits(l.phone) === phone));
  if (email) hit('email', db.prepare('SELECT id, dealer_id, status, created_at FROM leads WHERE LOWER(TRIM(email)) = ?').all(email));
  if (company && company.length >= 4) hit('company', db.prepare('SELECT id, dealer_id, status, created_at FROM leads WHERE LOWER(TRIM(company)) = ?').all(company));
  if (name && name.length >= 4 && company) hit('name', db.prepare("SELECT id, dealer_id, status, created_at FROM leads WHERE LOWER(TRIM(name)) = ? AND LOWER(TRIM(COALESCE(company,''))) = ?").all(name, company));
  const all = [...found.values()].sort((x, y) => Number(x.created_at || 0) - Number(y.created_at || 0));
  const mine = new Set(leadIds(d));
  const lead = all.find((l) => l.dealer_id && String(l.dealer_id) !== String(d.id) && !mine.has(l.id)) || all.find((l) => mine.has(l.id)) || all[0] || null;
  const yours = lead && mine.has(lead.id);
  return { possible_duplicate: on.size > 0, matched_on: [...on], yours: !!yours, your_enquiry: yours ? lead.id : null, lead_id_internal: lead ? lead.id : null };
}
/**
 * 19 Dec 2026 (owner decision D-1): a customer this dealer registered before. A genuine new requirement (another machine,
 * or the same machine again when the dealer confirms why) becomes a NEW enquiry linked to the earlier one, with the
 * dealer's credit; nothing is merged. The same customer and machine again within `repeat_guard_hours` is an accidental
 * double entry and is refused. Only the dealer's OWN enquiries count here (no other customer is revealed).
 */
const CLOSED_LEAD = ['won', 'lost', 'closed', 'junk', 'duplicate'];
function returningCustomer(user, v, now = Date.now()) {
  const d = me(user);
  const own = db.prepare('SELECT id FROM leads WHERE dealer_id = ?').all(d.id).map((r) => r.id); if (!own.length) return null;
  const phone = digits(v.phone); const email = low(v.email); const company = low(v.company);
  const rows = db.prepare(`SELECT l.id, l.phone, l.email, l.company, l.product, l.status, l.owner_id, l.created_at, e.product_category AS d_category, e.machine_type AS d_machine
    FROM leads l LEFT JOIN dealer_enquiry_details e ON e.lead_id = l.id WHERE l.id IN (${inList(own)}) ORDER BY l.created_at DESC`).all(...own)
    .filter((l) => (phone.length === 10 && digits(l.phone) === phone) || (email && low(l.email) === email) || (company.length >= 4 && low(l.company) === company));
  if (!rows.length) return null;
  const want = low(v.machine_type) || low(v.product || v.product_category);
  const same = (l) => !!want && [l.d_machine, l.product, l.d_category].some((x) => x && low(x) === want);
  const guardMs = portalSettings().rules.repeat_guard_hours * 3600000;
  // 23 Dec 2026 (dealer QA DEF-04): an enquiry already closed (won / lost / ...) is not an accidental double entry, even within the guard hours.
  const accidental = rows.find((l) => same(l) && !CLOSED_LEAD.includes(low(l.status)) && now - Number(l.created_at || 0) < guardMs);
  const openSame = rows.find((l) => same(l) && !CLOSED_LEAD.includes(low(l.status)));
  const prev = openSame || rows[0];
  return { previous: { id: prev.id, status: prev.status, owner_id: prev.owner_id || null }, accidental: accidental ? { id: accidental.id, created_at: accidental.created_at } : null,
    same_machine_open: openSame ? openSame.id : null, earlier_enquiries: rows.map((l) => l.id), guard_hours: portalSettings().rules.repeat_guard_hours };
}
/** Called by the route after the existing POST /api/leads handler created the enquiry. */
function afterEnquiryCreated(user, leadId, v, repeat = null) {
  const d = me(user);
  db.prepare(`INSERT OR REPLACE INTO dealer_enquiry_details (lead_id, dealer_id, contact_person, address, industry, product_category, machine_type, application, capacity, quantity, timeline, budget, description, requirements, registered_by, created_at, previous_lead_id, repeat_reason)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(leadId, d.id, v.contact_person || null, v.address || null, v.industry || null, v.product_category || null, v.machine_type || null, v.application || null, v.capacity || null, v.quantity, v.timeline || null, v.budget || null, v.description || null, v.requirements || null, user.id, Date.now(),
    repeat ? repeat.previous_lead_id : null, repeat ? (repeat.reason || null) : null);
  audit(user.id, 'dealer_enquiry_registered', 'lead', leadId, { dealer_id: d.id });
  if (repeat) audit(user.id, 'dealer_returning_customer_enquiry', 'lead', leadId, { dealer_id: d.id, previous_lead_id: repeat.previous_lead_id, same_machine_open: repeat.same_machine_open || null, reason: repeat.reason || null });
  const l = db.prepare('SELECT * FROM leads WHERE id = ?').get(leadId);
  ring(insideSales(l && l.state), `dlenq:${leadId}`, `Dealer enquiry: ${d.name}`, `${repeat ? `Returning customer (earlier enquiry ${repeat.previous_lead_id}${repeat.reason ? `; ${repeat.reason.slice(0, 80)}` : ''}). ` : ''}${v.company || v.name} (${v.city}) · ${v.product_category}. ${v.description.slice(0, 160)}`, leadId);
  ring(dealerUsers(d), `dlenqrec:${leadId}`, `Enquiry received: ${leadId}`, `${v.company || v.name} has been registered with Technopac. Reference ${leadId}.`, null);
  watchSet(d, 'enquiry', leadId, leadStage(l)[0]);
  return { id: leadId, reference: leadId, stage_label: leadStage(l)[1] };
}
/** A possible duplicate the dealer confirmed: no new enquiry, no merge - Technopac reviews the claim. */
function claimEnquiry(user, v, dup) {
  const d = me(user);
  const id = db.nextSequentialId('dealer_enquiry_claims', 'DCL-');
  // 19 Dec 2026 (owner decision D-3): Inside Sales verifies a routine duplicate; a customer another dealer already registered
  // is an ownership dispute and goes straight to the State Head of the state (Inside Sales is told).
  const matched = dup.lead_id_internal ? db.prepare('SELECT dealer_id FROM leads WHERE id = ?').get(dup.lead_id_internal) : null;
  const disputed = !!(matched && matched.dealer_id && String(matched.dealer_id) !== String(d.id));
  const now = Date.now();
  db.prepare('INSERT INTO dealer_enquiry_claims (id, dealer_id, payload, matched_lead_id, matched_on, status, created_by, created_at, dispute_reason, escalated_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(id, d.id, JSON.stringify(v), dup.lead_id_internal, dup.matched_on.join(','), disputed ? 'disputed' : 'pending', user.id, now,
    disputed ? 'The customer is already registered by another dealer (automatic)' : null, disputed ? now : null);
  audit(user.id, 'dealer_enquiry_duplicate_claim', 'dealer', d.id, { claim_id: id, matched_lead_id: dup.lead_id_internal, matched_on: dup.matched_on, disputed });
  if (disputed) ring([...stateHeads(v.state || d.state), ...insideSales(v.state)], `dlclaim:${id}`, `Dealer ownership dispute: ${d.name}`, `${v.company || v.name} is already registered by another dealer. The State Head decides in Dealer admin › Duplicate checks.`, dup.lead_id_internal);
  else ring([...insideSales(v.state), ...adminIds()], `dlclaim:${id}`, `Possible duplicate from dealer ${d.name}`, `${v.company || v.name} matches an existing enquiry (${dup.matched_on.join(', ')}). Review in Dealer admin › Duplicate checks.`, dup.lead_id_internal);
  ring(dealerUsers(d), `dlclaimrec:${id}`, `Enquiry received for duplicate check: ${id}`, `${v.company || v.name} may already be registered with Technopac. We will review it and update you.`, null);
  return { id, reference: id, duplicate_check: true, stage_label: 'Duplicate check' };
}

/* ------------------------------------------------------------------ customers */
function customerGroups(d) {
  const groups = new Map();
  const ids = leadIds(d); if (!ids.length) return groups;
  for (const l of db.prepare(`SELECT * FROM leads WHERE id IN (${inList(ids)}) ORDER BY created_at`).all(...ids)) {
    const k = digits(l.phone) || low(l.company) || l.id;
    const g = groups.get(k) || { key: null, leads: [] }; if (!g.key) g.key = l.id; g.leads.push(l); groups.set(k, g);
  }
  return groups;
}
function customers(user, q = {}) {
  const d = me(user); const search = low(q.search); const O = orderRows(d);
  let rows = [...customerGroups(d).values()].map((g) => { const l = g.leads[g.leads.length - 1]; const x = db.prepare('SELECT contact_person FROM dealer_enquiry_details WHERE lead_id = ?').get(l.id) || {};
    const ords = O.filter((o) => g.leads.some((ll) => ll.id === o.lead_id));
    return { id: g.key, name: l.name, company: l.company, contact_person: x.contact_person || l.name, phone: l.phone, city: l.city, state: l.state, enquiries: g.leads.length, orders: ords.length,
      status: ords.length ? 'Customer' : g.leads.some((ll) => !['won', 'lost'].includes(ll.status)) ? 'Prospect' : 'Closed' }; });
  if (search) rows = rows.filter((c) => [c.name, c.company, c.city, c.phone].some((x) => low(x).includes(search)));
  return paginate(rows, q);
}
function customer(d, key) {
  for (const g of customerGroups(d).values()) if (g.key === String(key)) return g;
  fail(404, 'Customer not found in your dealership', 'NOT_FOUND');
  return null;
}
function customerDetail(user, key) {
  const d = me(user); const g = customer(d, key); const l = g.leads[g.leads.length - 1];
  const ids = g.leads.map((x) => x.id);
  return { id: g.key, name: l.name, company: l.company, phone: l.phone, email: l.email, city: l.city, state: l.state,
    enquiries: enquiryRows(d).filter((e) => ids.includes(e.id)), orders: orderRows(d).filter((o) => ids.includes(o.lead_id)), quotations: quoteRows(d).filter((x) => ids.includes(x.lead_id)), messages: messagesFor(d, 'customer', g.key) };
}

/* ------------------------------------------------------------------ quotations, orders, dispatch, service */
const quotesOn = (d) => { if (!permsFor(d).show_quotations) fail(403, 'Quotations are not shared with your dealership', 'NO_QUOTATIONS'); };
function quotations(user, q = {}) {
  const d = me(user); quotesOn(d); const search = low(q.search); const p = period(q);
  const all = quoteRows(d).filter((x) => inP(x.sent_at, p));
  let rows = all;
  if (q.status === 'awaiting') rows = rows.filter((x) => ['sent', 'viewed'].includes(x.status)); else if (q.status) rows = rows.filter((x) => x.status === q.status);
  if (search) rows = rows.filter((x) => [x.id, x.customer, x.item, x.lead_id].some((y) => low(y).includes(search)));
  const summary = { total: all.length, awaiting: all.filter((x) => ['sent', 'viewed'].includes(x.status)).length, accepted: all.filter((x) => ['accepted', 'won'].includes(x.status)).length,
    rejected: all.filter((x) => x.status === 'rejected').length, revised: all.filter((x) => x.status === 'revised').length };
  return { ...paginate(rows, q), summary };
}
function quotation(user, id) {
  const d = me(user); quotesOn(d); const q = ownQuote(d, id); const perms = permsFor(d); const row = quoteRows(d).find((x) => x.id === q.id);
  let plan = null; try { plan = q.payment_plan ? JSON.parse(q.payment_plan) : null; } catch (_) { plan = null; }
  let terms = null; try { if (q.payment_terms_template_id) terms = db.prepare('SELECT * FROM payment_terms_templates WHERE id = ?').get(q.payment_terms_template_id); } catch (_) { terms = null; }
  let versions = []; try { versions = db.prepare('SELECT version_number, created_at FROM quotation_revisions WHERE quotation_id = ? ORDER BY version_number').all(q.id).map((r) => ({ version: r.version_number, at: r.created_at })); } catch (_) { versions = []; }
  // While a revision is being prepared the dealer keeps seeing the sent version's figures (from the archive).
  let v = q; if (row.revision_in_progress) { try { const a = db.prepare('SELECT * FROM quotation_revisions WHERE quotation_id = ? AND version_number = ? ORDER BY id DESC LIMIT 1').get(q.id, row.version); if (a) v = { ...q, ...Object.fromEntries(Object.entries(a).filter(([k, x]) => x !== null && !['id', 'quotation_id', 'created_at', 'created_by', 'approval_status'].includes(k))) }; } catch (_) { v = q; } }
  versions = versions.filter((x) => x.version < row.version);
  // 19 Dec 2026 (audit F4): specifications, payment plan and terms are not archived per version, so while a revision is being
  // prepared they would come from the unsent draft. The dealer then sees none of them (the sent PDF returns once re-sent).
  if (row.revision_in_progress) { plan = null; terms = null; }
  return { ...row, product: v.item, specifications: row.revision_in_progress ? null : (q.technical_summary || null), quantity: v.quantity || 1,
    unit_price: perms.show_prices && v.base_selling_price != null ? num(v.base_selling_price) : null, discount: perms.show_prices && v.discount_pct ? { pct: num(v.approved_discount_pct || v.discount_pct), amount: num(v.discount_amount) } : null,
    gst_pct: v.gst_pct != null ? num(v.gst_pct) : null, payment_terms: (terms && (terms.name || terms.label)) || (plan ? 'As per the payment plan' : null), payment_plan: Array.isArray(plan) ? plan.map((x) => ({ label: x.label || x.name || x.milestone, pct: x.pct || x.percent || null })) : null,
    delivery_terms: 'As stated in the quotation document', warranty_terms: 'As stated in the quotation document', pdf: row.pdf, versions,
    messages: messagesFor(d, 'quotation', q.id), can_acknowledge: perms.allow_quote_ack && ['sent', 'viewed', 'revised'].includes(row.status) && !row.acknowledged };
}
function orders(user, q = {}) {
  const d = me(user); const search = low(q.search); const p = period(q);
  let rows = orderRows(d).filter((o) => inP(o.order_date, p) || q.status === 'production');
  if (q.status === 'production') rows = rows.filter((o) => ['Production started', 'Production in progress', 'Quality inspection'].includes(o.progress));
  else if (['confirmed', 'ready', 'dispatched', 'delivered'].includes(q.status)) rows = orderRows(d).filter((o) => inP(o.order_date, p) && customerOrderStatus(o)[0] === q.status);
  if (search) rows = rows.filter((o) => [o.id, o.customer, o.item, o.quote_id].some((y) => low(y).includes(search)));
  const all = orderRows(d).filter((o) => inP(o.order_date, p));
  const summary = { total: all.length, production: all.filter((o) => ['Production started', 'Production in progress', 'Quality inspection'].includes(o.progress)).length,
    dispatched: all.filter((o) => o.dispatch_status === 'in_transit').length, delivered: all.filter((o) => o.dispatch_status === 'delivered').length };
  rows = rows.map((o) => ({ ...o, actual_dispatch: o.dispatch ? o.dispatch.date : null, delivery_status: o.dispatch_status === 'delivered' ? 'Delivered' : o.dispatch ? 'In transit' : 'Not dispatched', customer_status: customerOrderStatus(o) }));
  return { ...paginate(rows, q), summary };
}
// The five customer-facing order statuses (brief s11) from the existing production and dispatch records.
function customerOrderStatus(o) {
  if (o.dispatch_status === 'delivered') return ['delivered', 'Delivered'];
  if (o.dispatch_status === 'in_transit') return ['dispatched', 'Dispatched'];
  if (['ready', 'scheduled'].includes(o.dispatch_status)) return ['ready', 'Ready for Dispatch'];
  if (['Production started', 'Production in progress', 'Quality inspection'].includes(o.progress)) return ['production', 'In Production'];
  return ['confirmed', 'Order Confirmed'];
}
function order(user, id) {
  const d = me(user); const o = ownOrder(d, id); const row = orderRows(d).find((x) => x.id === o.id);
  return { ...row, confirmed_at: o.confirmed_at || null, specifications: o.technical_data_id ? 'As per the approved technical data sheet' : null, progress_steps: orderSteps(d, o).steps,
    documents: documentRows(d).filter((x) => x.related === o.id || (x.related || '').endsWith(` ${o.id}`)), messages: messagesFor(d, 'order', o.id) };
}
function dispatches(user, q = {}) {
  const d = me(user); const search = low(q.search);
  let rows = orderRows(d).map((o) => ({ order_id: o.id, customer: o.customer, product: o.item, status: o.dispatch_status, status_label: o.dispatch_label, dispatch_date: o.dispatch ? o.dispatch.date : null,
    transporter: o.dispatch ? o.dispatch.carrier : null, tracking: o.dispatch ? o.dispatch.reference : null, expected_delivery: o.expected_delivery, actual_delivery: deliveryDate(d, o.id), delivery_status: o.dispatch_status === 'delivered' ? 'Delivered' : (o.dispatch ? 'In transit' : 'Not dispatched') }));
  if (q.status === 'pending') rows = rows.filter((r) => r.status !== 'delivered'); else if (q.status) rows = rows.filter((r) => r.status === q.status);
  if (search) rows = rows.filter((r) => [r.order_id, r.customer, r.product].some((y) => low(y).includes(search)));
  return paginate(rows, q);
}
function deliveryDate(d, orderId) { const i = require('./delivery').info({ id: orderId }); return i.delivered ? i.at : null; }
function services(user, q = {}) {
  const d = me(user); const search = low(q.search);
  let rows = serviceRows(d);
  if (q.status === 'open') rows = rows.filter((s) => !['resolved', 'closed'].includes(s.status)); else if (q.status) rows = rows.filter((s) => s.status === q.status);
  if (search) rows = rows.filter((s) => [s.id, s.customer, s.product, s.machine_serial].some((y) => low(y).includes(search)));
  return paginate(rows, q);
}
function serviceDetail(user, id) {
  const d = me(user); const t = ownTicket(d, id); const row = serviceRows(d).find((x) => x.id === t.id);
  const tl = t.lead_id ? db.prepare('SELECT * FROM leads WHERE id = ?').get(t.lead_id) : null;
  const machine = tl && t.machine_serial_number ? (machineRows(tl).find((m) => m.serial_number && low(m.serial_number) === low(t.machine_serial_number)) || null) : null;
  return { ...row, machine, description: t.complaint, resolution: ['resolved', 'closed'].includes(t.status) ? (t.resolution_notes || t.closure_notes || null) : null, messages: messagesFor(d, 'service', t.id),
    uploads: db.prepare("SELECT id, original_name, category, uploaded_at FROM dealer_uploads WHERE dealer_id = ? AND entity_type = 'service' AND entity_id = ?").all(d.id, t.id).map((u) => ({ ...u, url: `/api/dealer-portal/documents/up-${u.id}` })) };
}
function createService(user, body = {}) {
  const d = me(user);
  const category = ISSUE_CATEGORIES[body.category] ? body.category : null;
  if (category === 'warranty') { if (!permsFor(d).allow_warranty) fail(403, 'Warranty claims are not enabled for your dealership', 'DEALER_FEATURE_OFF'); }
  else if (!permsFor(d).allow_service) fail(403, 'Service requests are not enabled for your dealership', 'DEALER_FEATURE_OFF');
  const lead = body.lead_id ? ownLead(d, body.lead_id) : null; if (!lead) fail(400, 'Choose the customer (one of your enquiries / customers)');
  if (!category) fail(400, 'Choose the issue category');
  // 12 Dec 2026: a warranty claim (or any request) can name one of this customer's registered machines; its warranty, from
  // the machine register, is written on the ticket for the Service Desk. The dealer never approves a warranty claim.
  let mach = null; if (body.machine_id) { mach = machineRows(lead).find((m) => m.id === String(body.machine_id)); if (!mach) fail(404, 'Machine not found for this customer', 'NOT_FOUND'); body.machine_serial = body.machine_serial || mach.serial_number; body.product = body.product || mach.model; }
  const wText = mach ? ` · Machine ${mach.id}${mach.serial_number ? ` (${mach.serial_number})` : ''}, warranty: ${mach.warranty_label}` : '';
  const details = txt(body.description || body.details, 2000); if (details.length < 10) fail(400, 'Describe the problem (at least 10 characters)');
  const priority = PRIORITY[body.priority] || 'normal';
  const id = db.nextSequentialId('dealer_requests', 'DRQ-');
  const instDay = /^\d{4}-\d{2}-\d{2}/.test(String(body.installation_date || '')) ? String(body.installation_date).slice(0, 10) : null;
  const out = require('./service-support').intake('Dealer / Distributor', { installation_date: instDay, address: txt(body.location, 200) || null, machine_id: mach ? mach.id : null, name: lead.name, phone: txt(body.contact, 20) || lead.phone, email: lead.email, company: lead.company, source: 'Dealer / Distributor', product: txt(body.product, 120) || lead.product,
    machine_serial_number: txt(body.machine_serial, 60) || null, state: lead.state, city: lead.city, lead_id: lead.id, priority,
    complaint: `${ISSUE_CATEGORIES[category]} via dealer ${d.name}: ${details}${wText}${body.location ? ` · Machine location: ${txt(body.location, 200)}` : ''}${body.installation_date ? ` · Installed: ${txt(body.installation_date, 10)}` : ''}`, idempotency_key: `dealer-request:${id}` }, user.id, user);
  if (!out || !out.ok) fail((out && out.status) || 400, (out && out.error) || 'Could not register the service request');
  const ticket = out.row ? out.row.id : null;
  try { db.prepare('UPDATE service_complaints SET complaint_category = COALESCE(complaint_category, ?) WHERE id = ?').run(category, ticket); } catch (_) { /* column optional */ }
  db.prepare('INSERT INTO dealer_requests (id, dealer_id, lead_id, type, product, machine_serial, details, service_complaint_id, requested_by, requested_at, category, priority, customer, installation_date, contact, location) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(id, d.id, lead.id, category === 'warranty' ? 'warranty' : 'service', txt(body.product, 120) || lead.product, txt(body.machine_serial, 60) || null, details, ticket, user.id, Date.now(), category, priority, lead.company || lead.name, txt(body.installation_date, 10) || null, txt(body.contact, 20) || null, txt(body.location, 200) || null);
  audit(user.id, 'dealer_request_created', 'dealer', d.id, { request_id: id, type: 'service', category, ticket });
  // The Service Desk of the state is told by the ticket itself (services/service-support.js announce): one notice, not two.
  ring(dealerUsers(d), `dlsvcrec:${ticket || id}`, `Service request registered: ${ticket || id}`, `${lead.company || lead.name}: ${ISSUE_CATEGORIES[category]}. The Service Desk will assign an engineer.`, null);
  const t = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(ticket); if (t) watchSet(d, 'service', ticket, ticketStatus(t)[0]);
  return { id, ticket };
}
function createSpare(user, body = {}) {
  const d = me(user); if (!permsFor(d).allow_spares) fail(403, 'Spare parts requests are not enabled for your dealership', 'DEALER_FEATURE_OFF');
  const lead = body.lead_id ? ownLead(d, body.lead_id) : null; if (!lead) fail(400, 'Choose the customer');
  const part = txt(body.part_name, 120); if (part.length < 2) fail(400, 'Enter the part name');
  const qty = Number(body.quantity); if (!Number.isSafeInteger(qty) || qty <= 0 || qty > 10000) fail(400, 'Quantity must be a whole number from 1 to 10,000');
  const urgency = ['normal', 'urgent', 'critical'].includes(body.urgency) ? body.urgency : 'normal';
  let related = null; if (body.related_ticket) related = ownTicket(d, body.related_ticket).id;
  const wantsQuote = body.request_quote === true || body.request_quote === 'true' || body.request_quote === 1;
  if (wantsQuote && !permsFor(d).allow_spare_quote) fail(403, 'Spare parts quotation requests are not enabled for your dealership', 'DEALER_FEATURE_OFF');
  const id = db.nextSequentialId('dealer_requests', 'DRQ-');
  db.prepare('INSERT INTO dealer_requests (id, dealer_id, lead_id, type, product, quantity, machine_serial, details, requested_by, requested_at, part_name, part_number, urgency, customer, status, related_ticket, category) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(id, d.id, lead.id, 'spare_parts', lead.product, qty, txt(body.machine_serial, 60) || null, txt(body.description, 1000) || part, user.id, Date.now(), part, txt(body.part_number, 60) || null, urgency, lead.company || lead.name, 'submitted', related, wantsQuote ? 'quote' : null);
  // 12 Dec 2026: a price quotation for the part is prepared in the existing quotation workflow (transaction type "spare
  // parts") by the customer's Sales Engineer; the dealer sees it only once it is officially sent (same rule as machines).
  if (wantsQuote) ring([lead.owner_id, d.assigned_sales_rep_id], `dlsparequote:${id}`, `Spare parts quotation requested by dealer ${d.name}`, `${lead.company || lead.name}: ${part} × ${qty}. Prepare a spare parts quotation for ${lead.id} (Quotations › transaction type Spare parts).`, lead.id);
  audit(user.id, 'dealer_request_created', 'dealer', d.id, { request_id: id, type: 'spare_parts', part, qty });
  const stores = db.prepare("SELECT id FROM users WHERE tier = 'purchase_stores' AND is_active = 1").all().map((r) => r.id);
  // 23 Dec 2026 (dealer QA DEF-10): the state's Service Manager is told as well, as the Super Admin's routing table says.
  ring([d.assigned_sales_rep_id, ...stores, ...tierIds(['service_manager'], lead.state || d.state)], `dlspare:${id}`, `Spare parts request from dealer ${d.name}`, `${lead.company || lead.name}: ${part} × ${qty} (${urgency}). Review in Dealer admin › Spare parts.`, lead.id);
  watchSet(d, 'spare', id, 'submitted');
  return { id, status: 'Submitted' };
}
/* ------------------------------------------------------------------ spec 2.18 audit additions (12 Dec 2026) */
// Machine quotation request from an authorised enquiry. The dealer only asks: the customer's actual assigned Sales Engineer
// is notified and prepares the quotation in the existing workflow; the dealer sees it only once it is officially sent.
function quoteRequestTrack(d, r) {
  const sent = quoteRows(d).filter((q) => q.lead_id === r.lead_id && Number(q.sent_at || 0) >= Number(r.requested_at)).sort((a, b) => Number(a.sent_at) - Number(b.sent_at))[0];
  if (sent) return { key: 'sent', label: 'Quotation sent', detail: sent.id, quotation: sent.id };
  if (r.status === 'closed') return { key: 'closed', label: 'Closed', detail: r.status_note || null };
  const prep = db.prepare("SELECT 1 FROM quotations WHERE lead_id = ? AND created_at >= ? AND COALESCE(status,'') NOT IN ('cancelled','superseded')").get(r.lead_id, r.requested_at);
  if (prep && permsFor(d).show_approval_progress) return { key: 'preparing', label: 'Quotation being prepared', detail: null };
  const l = db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(r.lead_id) || {};
  return { key: 'requested', label: l.owner_id ? 'With your Technopac Sales Engineer' : 'Waiting for a Sales Engineer', detail: null };
}
function quoteRequestsFor(d, leadId) {
  return db.prepare("SELECT * FROM dealer_requests WHERE dealer_id = ? AND lead_id = ? AND type = 'quotation' ORDER BY requested_at DESC").all(d.id, leadId).map((r) => ({ id: r.id, requested_at: r.requested_at, notes: r.details, ...quoteRequestTrack(d, r) }));
}
function createQuoteRequest(user, leadId, body = {}) {
  const d = me(user); if (!permsFor(d).allow_quote_request) fail(403, 'Quotation requests are not enabled for your dealership', 'DEALER_FEATURE_OFF');
  const l = ownLead(d, leadId);
  if (['lost', 'won'].includes(l.status)) fail(409, 'This enquiry is closed; register a new enquiry for a new requirement', 'ENQUIRY_CLOSED');
  const active = quoteRequestsFor(d, l.id).find((x) => ['requested', 'preparing'].includes(x.key));
  if (active) fail(409, `A quotation request for this enquiry is already open (${active.id})`, 'QUOTE_REQUEST_OPEN');
  const notes = txt(body.notes || body.details, 1000);
  const id = db.nextSequentialId('dealer_requests', 'DRQ-');
  db.prepare('INSERT INTO dealer_requests (id, dealer_id, lead_id, type, product, quantity, details, requested_by, requested_at, customer) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(id, d.id, l.id, 'quotation', txt(body.product, 120) || l.product || null, null, notes || 'Quotation requested', user.id, Date.now(), l.company || l.name);
  audit(user.id, 'dealer_request_created', 'dealer', d.id, { request_id: id, type: 'quotation', lead_id: l.id });
  // Same people the legacy request notified (dealer's Technopac rep + the enquiry's engineer); Inside Sales when nobody owns it.
  const to = [...new Set([d.assigned_sales_rep_id, l.owner_id].filter(Boolean))]; if (!l.owner_id) to.push(...insideSales(l.state));
  ring(to, `dlquotereq:${id}`, `Quotation request from dealer ${d.name}: ${l.id}`, `${l.company || l.name}: ${notes || l.product || 'quotation requested'}`, l.id);
  return { id, lead_id: l.id, status: l.owner_id ? 'With your Technopac Sales Engineer' : 'Waiting for a Sales Engineer', notified: to.length };
}
// Spare parts quotation linked to a spare request: the first officially sent "spare parts" quotation for that customer after
// the request (quoteRows already applies the sent-only rule and the quotation switches).
function spareQuoteTrack(d, r) {
  const spareIds = new Set(db.prepare("SELECT id FROM quotations WHERE lead_id = ? AND transaction_type = 'spare_parts'").all(r.lead_id).map((x) => x.id));
  const q = quoteRows(d).filter((x) => x.lead_id === r.lead_id && spareIds.has(x.id) && Number(x.sent_at || 0) >= Number(r.requested_at)).sort((a, b) => Number(a.sent_at) - Number(b.sent_at))[0];
  return q ? { key: 'sent', label: 'Quotation sent', quotation: q.id } : { key: 'requested', label: 'Quotation requested', quotation: null };
}
// Machines of one of the dealer's customers, with warranty from the machine register (no internal notes).
function machineRows(lead) {
  let rows = []; try { rows = db.prepare('SELECT m.id, m.serial_number, m.model_name, m.order_id, w.start_date, w.end_date, w.status AS wstatus, w.terms FROM machines m LEFT JOIN warranties w ON w.machine_id = m.id WHERE m.customer_lead_id = ? AND COALESCE(m.status, \'active\') = \'active\' ORDER BY m.created_at').all(lead.id); } catch (_) { rows = []; }
  const today = Date.now();
  return rows.map((m) => { const end = m.end_date ? Number(m.end_date) : null; const st = end ? (end >= today ? 'active' : 'expired') : 'not_available';
    return { id: m.id, serial_number: m.serial_number || null, model: m.model_name, order_id: m.order_id || null, warranty_status: st, warranty_start: dayOf(m.start_date), warranty_end: dayOf(end),
      warranty_label: st === 'active' ? `In warranty until ${dayOf(end)}` : st === 'expired' ? `Warranty ended on ${dayOf(end)}` : 'Warranty details not available', warranty_terms: m.terms || null }; });
}
function machines(user, q = {}) { const d = me(user); const l = ownLead(d, q.lead_id); return { lead_id: l.id, rows: machineRows(l) }; }
// Invoices & payments (12 Dec 2026). Only when the Super Admin has authorised the dealership (show_invoices, default off),
// and only invoices of confirmed orders that came from the dealership's OWN registered enquiries - never another order of
// the same customer, and never orders reached through a share. Figures come from the Accounts records: the issued tax
// invoice and the verified payments (order_payments, the shared balance rule). No bank references, ledgers, costs or margins.
function invoiceRows(d) {
  const p = permsFor(d); if (!p.show_invoices) return [];
  let books; try { books = require('./accounts-books'); books.ensureSchema(); } catch (_) { return []; }
  let summary = null; try { summary = require('../routes/accounts').orderPaymentSummary; } catch (_) { summary = null; }
  const own = new Set(db.prepare('SELECT id FROM leads WHERE dealer_id = ?').all(d.id).map((r) => r.id));
  const orders = orderRows(d).filter((o) => own.has(o.lead_id));
  const out = [];
  for (const o of orders) {
    const inv = db.prepare("SELECT * FROM invoices WHERE order_id = ? AND status = 'issued' ORDER BY invoice_date, id").all(o.id); if (!inv.length) continue;
    const full = db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id);
    let sm = null; try { sm = summary ? summary(full) : null; } catch (_) { sm = null; }
    let pool = sm ? Number(sm.total_paid || 0) : 0;
    const due = sm ? (sm.next_due_at || sm.payment_due_date || null) : null;
    for (const i of inv) {
      const total = Number(i.total || 0); const got = Math.min(pool, total); pool -= got; const outst = Math.max(0, Math.round((total - got) * 100) / 100);
      let status = outst <= 1 ? 'paid' : got > 0 ? 'partial' : 'unpaid'; if (status !== 'paid' && sm && sm.overdue) status = 'overdue';
      const LABEL = { paid: 'Paid', partial: 'Partially Paid', unpaid: 'Unpaid', overdue: 'Overdue' };
      out.push({ id: i.id, invoice_no: i.invoice_no, invoice_date: dayOf(i.invoice_date), customer: i.customer_name || o.customer, order_id: o.id, amount: total,
        payment_status: p.show_payment_status ? status : null, payment_status_label: p.show_payment_status ? LABEL[status] : null,
        received: p.show_payment_amounts ? Math.round(got * 100) / 100 : null, outstanding: p.show_payment_amounts ? outst : null,
        due_date: p.show_payment_status && status !== 'paid' && due ? dayOf(due) : null,
        view_url: `/api/dealer-portal/invoices/${i.id}/view`, download_url: p.allow_invoice_pdf ? `/api/dealer-portal/invoices/${i.id}/download` : null });
    }
  }
  return out.sort((a, b) => String(b.invoice_date).localeCompare(String(a.invoice_date)));
}
function invoices(user, q = {}) {
  const d = me(user); const p = permsFor(d);
  if (!p.show_invoices) fail(403, 'Invoices are not shared with your dealership', 'NO_INVOICES');
  let rows = invoiceRows(d); const sq = low(q.search); if (sq) rows = rows.filter((r) => [r.invoice_no, r.customer, r.order_id].some((y) => low(y).includes(sq)));
  if (q.status && p.show_payment_status) rows = rows.filter((r) => r.payment_status === q.status);
  return { ...paginate(rows, q), show_payment_status: !!p.show_payment_status, show_payment_amounts: !!p.show_payment_amounts, allow_download: !!p.allow_invoice_pdf };
}
function invoiceDocument(user, id, download) {
  const d = me(user); const p = permsFor(d);
  if (!p.show_invoices) fail(403, 'Invoices are not shared with your dealership', 'NO_INVOICES');
  if (download && !p.allow_invoice_pdf) fail(403, 'Invoice downloads are not enabled for your dealership', 'DEALER_FEATURE_OFF');
  const row = invoiceRows(d).find((r) => String(r.id) === String(id)); if (!row) fail(404, 'Invoice not found in your dealership', 'NOT_FOUND');
  const i = db.prepare('SELECT * FROM invoices WHERE id = ?').get(Number(row.id)); const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(i.order_id);
  audit(user.id, download ? 'dealer_invoice_downloaded' : 'dealer_invoice_viewed', 'dealer', d.id, { invoice: i.invoice_no, order_id: i.order_id });
  return { html: require('./accounts-books').invoiceHtml(i, o), name: `${String(i.invoice_no).replace(/[^A-Za-z0-9_-]+/g, '-')}.html` };
}
function permissions(user) { const d = me(user); return { dealer_id: d.id, perms: permsFor(d) }; }

/* ------------------------------------------------------------------ AMC enquiries (12 Dec 2026) */
// Owner (12 Dec): AMC Enquiry is its own request type inside Service Requests and goes to the existing AMC Coordinator
// workflow, not to the Service Desk. New AMC: the same AMC request a Sales Engineer raises (routes/amc.js
// createAmcRequestRecord -> amc_requests -> AMC Desk "New AMC requests" + the state's AMC Coordinator). Renewal: opens (or
// reuses) the contract's renewal follow-up (services/amc-coordinator-panel.js dealerRenewalEnquiry). The dealer never sets
// prices or terms; the dealer's copy (dealer_requests type 'amc', related_ticket = AMR-/ARN- id) is only for tracking.
const AMC_KINDS = { new: 'New AMC', renewal: 'AMC renewal' };
const AMC_COVER = { non_comprehensive: 'Non-comprehensive (service visits + labour)', comprehensive: 'Comprehensive (spares included)', labour_only: 'Labour only (breakdown calls)' };
const AMC_RENEWAL_DEALER = { following_up: ['with_amc_desk', 'With the AMC Coordinator'], proposal_requested: ['proposal', 'Renewal proposal being prepared'], proposal_submitted: ['proposal', 'Renewal proposal being prepared'],
  proposal_returned: ['proposal', 'Renewal proposal being prepared'], approved: ['with_customer', 'Renewal proposal with the customer'], customer_accepted: ['accepted', 'Customer accepted · renewal being processed'],
  forwarded: ['accepted', 'Customer accepted · renewal being processed'], renewed: ['renewed', 'Renewed'], customer_rejected: ['closed', 'Closed · not renewed'], not_interested: ['closed', 'Closed · not renewed'] };
const tableExists = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
const dayOf = (ms) => (ms ? new Date(Number(ms) + 5.5 * 3600000).toISOString().slice(0, 10) : null);
function amcContractsOf(d) {
  const ids = leadIds(d); if (!ids.length) return [];
  return db.prepare(`SELECT a.*, l.company, l.name FROM amc a JOIN leads l ON l.id = a.lead_id WHERE a.lead_id IN (${inList(ids)}) ORDER BY a.expiry_date ASC`).all(...ids);
}
function openRenewalId(amcId) {
  if (!tableExists('amc_renewals')) return null;
  const OPEN = require('./amc-coordinator-panel').OPEN_RENEWAL;
  const r = db.prepare(`SELECT id FROM amc_renewals WHERE amc_id = ? AND status IN (${OPEN.map(() => '?').join(',')}) ORDER BY created_at DESC LIMIT 1`).get(amcId, ...OPEN);
  return r ? r.id : null;
}
function amcTrack(r) {
  if (r.category === 'renewal') {
    const ren = tableExists('amc_renewals') ? db.prepare('SELECT * FROM amc_renewals WHERE id = ?').get(r.related_ticket) : null;
    if (!ren) return { key: 'with_amc_desk', label: 'With the AMC Coordinator', detail: null, contract: null, new_contract: null };
    const [key, label] = AMC_RENEWAL_DEALER[ren.status] || ['with_amc_desk', 'With the AMC Coordinator'];
    const next = ren.status === 'renewed' ? db.prepare('SELECT id FROM amc WHERE renewed_from_id = ?').get(ren.amc_id) : null;
    return { key, label, detail: next ? `New contract ${next.id}` : null, contract: ren.amc_id, new_contract: next ? next.id : null, updated_at: ren.updated_at || null };
  }
  const q = tableExists('amc_requests') ? db.prepare('SELECT * FROM amc_requests WHERE id = ?').get(r.related_ticket) : null;
  if (!q) return { key: 'with_amc_desk', label: 'With the AMC Coordinator', detail: null, contract: null, new_contract: null };
  if (q.status === 'converted') return { key: 'contract_created', label: 'AMC contract created', detail: q.amc_id ? `Contract ${q.amc_id}` : null, contract: null, new_contract: q.amc_id || null, updated_at: q.decided_at };
  if (q.status === 'declined') return { key: 'declined', label: 'Not taken up', detail: q.decision_note || null, contract: null, new_contract: null, updated_at: q.decided_at };
  return { key: 'with_amc_desk', label: 'With the AMC Coordinator', detail: null, contract: null, new_contract: null, updated_at: q.created_at };
}
function amcRows(d) {
  return db.prepare("SELECT * FROM dealer_requests WHERE dealer_id = ? AND type = 'amc' ORDER BY requested_at DESC").all(d.id).map((r) => {
    const t = amcTrack(r);
    return { id: r.id, kind: r.category, kind_label: AMC_KINDS[r.category] || 'AMC', reference: r.related_ticket, lead_id: r.lead_id, customer: r.customer, machine: r.product, notes: r.details,
      submitted_at: r.requested_at, status: t.key, status_label: t.label, status_detail: t.detail, contract: t.contract, new_contract: t.new_contract, updated_at: t.updated_at || r.requested_at };
  });
}
function amcOptions(d) {
  const now = Date.now(); const contracts = amcContractsOf(d);
  const pendingFor = (orderId) => (tableExists('amc_requests') ? db.prepare("SELECT id FROM amc_requests WHERE order_id = ? AND status = 'pending'").get(orderId) : null);
  const orders = orderRows(d).map((o) => {
    const active = contracts.find((a) => a.order_id === o.id && a.status !== 'cancelled');
    const pend = pendingFor(o.id);
    return { id: o.id, customer: o.customer, machine: o.item || null, eligible: !active && !pend, reason: active ? `Has an AMC contract (${active.id}); use AMC renewal` : pend ? `AMC request ${pend.id} is already with the AMC Coordinator` : null };
  });
  const mine = new Set(db.prepare("SELECT related_ticket FROM dealer_requests WHERE dealer_id = ? AND type = 'amc' AND category = 'renewal'").all(d.id).map((r) => r.related_ticket));
  const renewable = contracts.filter((a) => a.status === 'active').map((a) => {
    const open = openRenewalId(a.id); const asked = open && mine.has(open);
    return { id: a.id, customer: a.company || a.name, machine: a.item || null, expiry: dayOf(a.expiry_date), expired: Number(a.expiry_date) < now, eligible: !asked, reason: asked ? 'You already asked for this renewal; track it below' : null };
  });
  return { kinds: AMC_KINDS, coverage: AMC_COVER, orders, contracts: renewable };
}
function amcList(user, q = {}) {
  const d = me(user); const enabled = !!permsFor(d).allow_amc;
  let rows = amcRows(d); const search = low(q.search);
  if (search) rows = rows.filter((r) => [r.id, r.reference, r.customer, r.machine, r.contract].some((y) => low(y).includes(search)));
  return { enabled, rows, options: enabled ? amcOptions(d) : null };
}
function createAmc(user, body = {}) {
  const d = me(user); if (!permsFor(d).allow_amc) fail(403, 'AMC enquiries are not enabled for your dealership', 'DEALER_FEATURE_OFF');
  const kind = AMC_KINDS[body.kind] ? body.kind : fail(400, 'Choose New AMC or AMC renewal');
  const notes = txt(body.notes, 1000);
  const int = (v, lo, hi, label) => { if (v === undefined || v === null || v === '') return null; const n = Number(v); if (!Number.isInteger(n) || n < lo || n > hi) fail(400, `${label} must be a whole number from ${lo} to ${hi}`); return n; };
  const id = db.nextSequentialId('dealer_requests', 'DRQ-');
  let reference; let lead; let machine;
  if (kind === 'new') {
    const order = orderRows(d).find((o) => o.id === String(body.order_id || ''));
    if (!order) fail(body.order_id ? 404 : 400, body.order_id ? 'Order not found in your dealership' : 'Choose the customer machine (confirmed order)', body.order_id ? 'NOT_FOUND' : undefined);
    const coverage = body.coverage ? (AMC_COVER[body.coverage] ? body.coverage : fail(400, 'Choose a valid coverage')) : null;
    const visits = int(body.visits_per_year, 1, 12, 'Visits per year'); const months = int(body.duration_months, 6, 60, 'Duration (months)');
    const active = db.prepare("SELECT id FROM amc WHERE order_id = ? AND status != 'cancelled'").get(order.id);
    if (active) fail(409, `This machine already has an AMC contract (${active.id}). Choose AMC renewal instead.`, 'AMC_ACTIVE');
    const out = require('../routes/amc').createAmcRequestRecord(user, { order_id: order.id, machine: order.item, coverage, visits_per_year: visits, duration_months: months, notes: `Dealer ${d.name}${notes ? `: ${notes}` : ''}` }, { scopeChecked: true, via: 'dealer', dealerName: d.name });
    if (out.status >= 300) fail(out.status, out.body.error || 'Could not send the AMC enquiry', out.body.code);
    reference = out.body.id; lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(order.lead_id); machine = order.item || null;
  } else {
    const a = amcContractsOf(d).find((x) => x.id === String(body.amc_id || ''));
    if (!a) fail(body.amc_id ? 404 : 400, body.amc_id ? 'AMC contract not found in your dealership' : 'Choose the AMC contract to renew', body.amc_id ? 'NOT_FOUND' : undefined);
    const open = openRenewalId(a.id);
    if (open && db.prepare("SELECT 1 FROM dealer_requests WHERE dealer_id = ? AND type = 'amc' AND related_ticket = ?").get(d.id, open)) fail(409, 'You already asked for this renewal; track it in AMC enquiries', 'AMC_RENEWAL_ASKED');
    const out = require('./amc-coordinator-panel').dealerRenewalEnquiry(user, a.id, { dealerName: d.name, note: notes });
    reference = out.renewal_id; lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(a.lead_id); machine = a.item || null;
  }
  db.prepare('INSERT INTO dealer_requests (id, dealer_id, lead_id, type, product, details, requested_by, requested_at, category, customer, related_ticket) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(id, d.id, lead.id, 'amc', machine, notes || AMC_KINDS[kind], user.id, Date.now(), kind, lead.company || lead.name, reference);
  audit(user.id, 'dealer_request_created', 'dealer', d.id, { request_id: id, type: 'amc', kind, reference });
  ring(dealerUsers(d), `dlamcrec:${id}`, `AMC enquiry registered: ${id}`, `${lead.company || lead.name}: ${AMC_KINDS[kind]}. The AMC Coordinator will contact you.`, null);
  const row = amcRows(d).find((x) => x.id === id); watchSet(d, 'amc', id, row ? row.status : 'with_amc_desk');
  return { id, reference, kind, status: row ? row.status_label : 'With the AMC Coordinator' };
}
/** Legacy endpoint kept for the older screen and tests: quotation / spare-parts / service / warranty request. */
function createRequest(user, body = {}) {
  const d = me(user);
  const type = REQUEST_TYPES[body.type] ? body.type : null;
  if (!type) fail(400, 'Choose what you need: quotation, spare parts, service visit or warranty claim');
  const details = txt(body.details, 2000); if (details.length < 5) fail(400, 'Describe what you need (at least 5 characters)');
  if (type === 'service' || type === 'warranty') { const r = createService(user, { ...body, category: type === 'warranty' ? 'warranty' : 'technical', description: details.length >= 10 ? details : `${details} (dealer request)` }); return { id: r.id, type, ticket: r.ticket }; }
  if (type === 'quotation' && body.lead_id) { const r = createQuoteRequest(user, body.lead_id, { notes: details, product: body.product }); return { id: r.id, type, ticket: null }; }
  if (type === 'amc') { const r = createAmc(user, { ...body, notes: body.notes || details }); return { id: r.id, type, ticket: r.reference }; }
  if (type === 'spare_parts') { const r = createSpare(user, { ...body, part_name: body.part_name || body.product || details.slice(0, 60), quantity: body.quantity || 1, description: details }); return { id: r.id, type, ticket: null }; }
  let lead = null; if (body.lead_id) lead = ownLead(d, body.lead_id);
  if (type === 'quotation' && !lead) fail(400, 'Choose the customer (one of your registered enquiries)');
  const qty = body.quantity === undefined || body.quantity === '' ? null : Number(body.quantity);
  if (qty !== null && (!Number.isSafeInteger(qty) || qty <= 0 || qty > 10000)) fail(400, 'Quantity must be a whole number from 1 to 10,000');
  const id = db.nextSequentialId('dealer_requests', 'DRQ-');
  db.prepare('INSERT INTO dealer_requests (id, dealer_id, lead_id, type, product, quantity, machine_serial, details, requested_by, requested_at, status) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(id, d.id, lead ? lead.id : null, type, txt(body.product, 120) || (lead && lead.product) || null, qty, txt(body.machine_serial, 60) || null, details, user.id, Date.now(), type === 'spare_parts' ? 'submitted' : null);
  audit(user.id, 'dealer_request_created', 'dealer', d.id, { request_id: id, type, lead_id: lead ? lead.id : null });
  ring([d.assigned_sales_rep_id, lead && lead.owner_id], `dealer:${id}`, `${REQUEST_TYPES[type]} request from dealer ${d.name}`, `${lead ? `${lead.company || lead.name}: ` : ''}${details.slice(0, 200)}`, lead ? lead.id : null);
  return { id, type, ticket: null };
}
function spares(user, q = {}) { const d = me(user); let rows = requestRows(d).filter((r) => r.type === 'spare_parts'); if (q.status) rows = rows.filter((r) => r.status_key === q.status); return paginate(rows, q); }

/* ------------------------------------------------------------------ messages / actions on a record */
const DEALER_KINDS = { enquiry: ['update_request', 'additional_info', 'correction', 'message'], customer: ['additional_info', 'correction', 'message'], quotation: ['acknowledged', 'revision', 'feedback', 'clarification', 'message'],
  order: ['update_request', 'clarification', 'change_request', 'delivery_ack', 'delivery_issue', 'message'], service: ['additional_info', 'feedback', 'reopen', 'message'], spare: ['message', 'update_request'], general: ['message'], profile: ['message'] };
function postMessage(user, body = {}) {
  const d = me(user);
  const type = ENTITY_TYPES.includes(body.entity_type) ? body.entity_type : fail(400, 'Choose the record');
  const kind = (DEALER_KINDS[type] || []).includes(body.kind) ? body.kind : fail(400, 'That action is not available for this record', 'BAD_KIND');
  if (!permsFor(d).show_communications && kind !== 'acknowledged' && kind !== 'delivery_ack') fail(403, 'Messages with Technopac are not enabled for your dealership', 'DEALER_FEATURE_OFF');
  const id = ['general', 'profile'].includes(type) ? null : txt(body.entity_id, 40);
  const ent = String(id || '').startsWith('DCL-') && type === 'enquiry' ? (db.prepare('SELECT * FROM dealer_enquiry_claims WHERE id = ? AND dealer_id = ?').get(id, d.id) || fail(404, 'Enquiry not found in your dealership', 'NOT_FOUND')) : ownEntity(d, type, id);
  const text = txt(body.body || body.message, 2000);
  if (kind === 'acknowledged') { if (!permsFor(d).allow_quote_ack) fail(403, 'Quotation acknowledgement is not enabled for your dealership', 'DEALER_FEATURE_OFF'); if (!['sent', 'viewed', 'revised'].includes(ent.status)) fail(409, 'This quotation can no longer be acknowledged'); if (db.prepare("SELECT id FROM dealer_messages WHERE dealer_id = ? AND entity_type = 'quotation' AND entity_id = ? AND kind = 'acknowledged'").get(d.id, id)) fail(409, 'Already acknowledged'); }
  else if (kind !== 'delivery_ack' && text.length < 3) fail(400, 'Write the details');
  // 23 Dec 2026 (owner decision G): optional, once per order, only after dispatch; it does not change the official status.
  if (kind === 'delivery_ack') { if (ent.dispatch_status !== 'dispatched') fail(409, 'The order has not been dispatched yet'); if (db.prepare("SELECT id FROM dealer_messages WHERE dealer_id = ? AND entity_type = 'order' AND entity_id = ? AND kind IN ('delivery_ack','delivery_confirmed')").get(d.id, id)) fail(409, 'You have already acknowledged this delivery', 'ALREADY_ACKNOWLEDGED'); }
  const category = kind === 'delivery_issue' ? (DELIVERY_ISSUES[body.category] ? body.category : fail(400, 'Choose what is wrong with the delivery', 'ISSUE_CATEGORY')) : null;
  if (kind === 'delivery_issue' && ent.dispatch_status !== 'dispatched') fail(409, 'The order has not been dispatched yet');
  if (kind === 'reopen' && !['resolved', 'closed'].includes(ent.status)) fail(409, 'Only a resolved or closed request can be reopened');
  const mid = db.prepare('INSERT INTO dealer_messages (dealer_id, entity_type, entity_id, kind, body, from_dealer, author_id, status, created_at) VALUES (?,?,?,?,?,1,?,?,?)')
    .run(d.id, type, id, kind, text || MSG_KINDS[kind], user.id, ['acknowledged', 'delivery_ack', 'feedback'].includes(kind) ? 'noted' : 'open', Date.now()).lastInsertRowid;
  if (category) db.prepare('UPDATE dealer_messages SET category = ? WHERE id = ?').run(category, mid);
  audit(user.id, `dealer_${kind}`, type === 'quotation' ? 'quotation' : type === 'order' ? 'order' : 'dealer', id || d.id, { dealer_id: d.id, message_id: mid });
  const topic = topicFor(type, kind, body.topic); db.prepare('UPDATE dealer_messages SET topic = ? WHERE id = ?').run(topic, mid);
  const ctx = messageContext(d, type, id);
  // 19 Dec 2026 (owner decision D-2): the people who may answer it are the people told (messageResponders).
  const head = category ? `${DELIVERY_ISSUES[category]} · ` : kind === 'delivery_ack' ? 'Record the official delivery in Production if not done yet · ' : '';
  ring([...messageResponders(d, { entity_type: type, entity_id: id, kind, topic, category }), ...(category ? [ctx.owner] : []), ...(['correction', 'change_request', 'revision'].includes(kind) ? adminIds() : [])], `dlmsg:${mid}`, `${category ? 'Delivery issue' : MSG_KINDS[kind]} from dealer ${d.name}`, `${head}${MSG_TOPICS[topic]} · ${type} ${id || ''}: ${(text || MSG_KINDS[kind]).slice(0, 170)}`, ctx.leadId);
  return { id: mid, kind, status: 'sent', messages: messagesFor(d, type, id) };
}
function addUpload(user, type, id, file, category) {
  const d = me(user); if (!file) fail(400, 'Choose a file');
  if (!['enquiry', 'service', 'order', 'spare', 'customer', 'general'].includes(type)) fail(400, 'Uploads are for enquiries, service requests, orders, spare requests and customers');
  const ent = type !== 'general' ? ownEntity(d, type, id) : null;
  // 23 Dec 2026 (owner decision H): upload once - the same file on the same record is refused (content hash, not the name).
  const sha = require('./attachment-security').fileSha256(file);
  const entityId = type === 'general' ? null : String(id);
  if (sha && db.prepare('SELECT 1 FROM dealer_uploads WHERE dealer_id = ? AND entity_type = ? AND COALESCE(entity_id, \'\') = COALESCE(?, \'\') AND sha256 = ?').get(d.id, type, entityId, sha)) fail(409, 'This file is already uploaded here', 'DUPLICATE_FILE');
  // The enquiry the file belongs to, so it appears on that enquiry's Documents tab for staff ("From the dealer").
  let leadId = null;
  if (type === 'enquiry') leadId = String(id);
  else if (['order', 'service', 'spare'].includes(type) && ent) leadId = ent.lead_id || null;
  else if (type === 'customer' && ent && ent.leads && ent.leads.length) leadId = ent.leads[ent.leads.length - 1].id;
  if (leadId && String(leadId).startsWith('DCL-')) leadId = null;
  const uid = db.prepare('INSERT INTO dealer_uploads (dealer_id, entity_type, entity_id, category, original_name, path, mime, size, uploaded_by, uploaded_at, lead_id, sha256) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(d.id, type, entityId, txt(category, 40) || null, file.originalname, file.relPath, file.mimetype, file.size, user.id, Date.now(), leadId, sha).lastInsertRowid;
  audit(user.id, 'dealer_document_uploaded', 'dealer', d.id, { upload_id: uid, entity_type: type, entity_id: id, name: file.originalname, lead_id: leadId });
  // 19 Dec 2026 (audit E10) + 23 Dec 2026 (owner decision H, automatic routing): one bell notice to the people who handle
  // the record. Enquiry / order / customer: the enquiry's Sales Engineer and the dealer's Technopac rep; service: the
  // service desk of the state; spare: Stores. A general file goes to the dealer's rep (the dealer managers when the dealer
  // has none) and is listed in Dealer admin > the dealer > Files from the dealer.
  try {
    const owner = leadId ? (db.prepare('SELECT owner_id FROM leads WHERE id = ?').get(leadId) || {}).owner_id : null;
    const extra = type === 'service' && ent ? supportIds(ent.state) : type === 'spare' ? db.prepare("SELECT id FROM users WHERE tier = 'purchase_stores' AND is_active = 1").all().map((r) => r.id) : [];
    let to = [d.assigned_sales_rep_id, owner, ...extra].filter(Boolean);
    if (!to.length) to = type === 'general' ? dealerManagers(d) : [...insideSales(d.state), ...dealerManagers(d)];
    ring(to, `dlupload:${uid}`, `File from dealer ${d.name}`, `${file.originalname} on ${type}${id && type !== 'general' ? ` ${id}` : ''}${category ? ` (${txt(category, 40)})` : ''}${type === 'general' ? '. Open it in Dealer admin > Dealers > Files from the dealer.' : ''}`, leadId);
  } catch (_) { /* the upload is saved; the notice is best effort */ }
  return { id: uid, url: `/api/dealer-portal/documents/up-${uid}` };
}
/** Staff who manage this dealer: Dealer management edit right in the dealer's state, else the Super Admins. */
function dealerManagers(d) {
  try {
    const r = require('./rbac-discount-engine');
    const ids = db.prepare("SELECT * FROM users WHERE is_active = 1 AND tier IN ('state_head','branch_head','sales_manager','sales_head','sales_director')").all()
      .filter((u) => (!u.state || !d.state || low(u.state) === low(d.state) || u.access_scope === 'all_india') && r.checkModulePermission(u, 'dealer_management', 'E')).map((u) => u.id);
    return ids.length ? ids : adminIds();
  } catch (_) { return adminIds(); }
}
/** The latest Service Manager approval of a ticket's report, when it covers the latest version (a newer, unreviewed version hides it). */
function approvedReport(ticketId) {
  try {
    const rv = db.prepare('SELECT * FROM service_report_reviews WHERE ticket_id = ? ORDER BY id DESC LIMIT 1').get(String(ticketId));
    if (!rv || rv.status !== 'approved') return null;
    const last = db.prepare('SELECT MAX(version) v FROM service_report_revisions WHERE ticket_id = ?').get(String(ticketId)).v || 1;
    return Number(rv.version || 1) >= last ? { version: Number(rv.version || 1), at: rv.decided_at || rv.created_at, by: rv.decided_by } : null;
  } catch (_) { return null; }
}
/** Customer-facing service report (no internal notes, no costs): printable HTML. */
function serviceReportHtml(t, ap) {
  const e = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nm = (uid) => (uid ? (db.prepare('SELECT name FROM users WHERE id = ?').get(uid) || {}).name || '' : '');
  let parts = []; try { parts = JSON.parse(t.parts_used || '[]'); } catch (_) { parts = []; }
  const row = (k, v) => (v ? `<tr><th>${e(k)}</th><td>${e(v).replace(/\n/g, '<br>')}</td></tr>` : '');
  const day = (ms) => (ms ? istDay(ms) : '');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Service report ${e(t.id)}</title><style>body{font:14px/1.5 Arial,sans-serif;color:#1f2937;max-width:780px;margin:24px auto;padding:0 16px}h1{font-size:20px;color:#0b2a4a;margin:0 0 4px}p.m{color:#6b7280;margin:0 0 16px}table{border-collapse:collapse;width:100%;margin:0 0 16px}th,td{border:1px solid #d1d5db;padding:6px 8px;text-align:left;vertical-align:top}th{background:#f3f4f6;width:30%}@media print{body{margin:0}}</style></head><body>
<h1>Technopac service report ${e(t.id)}</h1><p class="m">Approved by the Service Manager on ${e(day(ap.at))}${ap.version > 1 ? ` · version ${ap.version}` : ''}</p>
<table>${row('Customer', t.company || t.name)}${row('Location', [t.city, t.state].filter(Boolean).join(', '))}${row('Machine', t.product)}${row('Serial number', t.machine_serial_number)}${row('Reported problem', t.complaint)}${row('Visit date', t.visit_scheduled_date || day(t.check_out_at))}${row('Service engineer', nm(t.owner_id))}</table>
<table>${row('Diagnosis', t.problem_cause)}${row('Work performed', t.action_taken)}${row('Resolution', t.resolution_notes)}${row('Parts used', parts.map((x) => `${x.name} x ${x.qty}`).join('\n'))}${row('Status', ticketStatus(t)[1])}</table>
</body></html>`;
}
/** Resolve a document key to something the route can send, after the ownership check. */
function documentFor(user, key) {
  const d = me(user); const m = /^(file|quote|oc|up|disp|srv)-(.+)$/.exec(String(key || '')); if (!m) fail(404, 'Document not found', 'NOT_FOUND');
  const [, kind, id] = m;
  if (kind === 'disp') {
    if (!permsFor(d).share_dispatch_docs) fail(403, 'Dispatch documents are not shared with your dealership', 'DEALER_FEATURE_OFF');
    const o = ownOrder(d, id); if (o.dispatch_status !== 'dispatched' || !o.dispatch_file) fail(404, 'Document not found', 'NOT_FOUND');
    audit(user.id, 'dealer_document_downloaded', 'order', o.id, { dealer_id: d.id, kind: 'dispatch' });
    return { type: 'dispatch', file: o.dispatch_file, name: `Dispatch_${o.id}${require('path').extname(o.dispatch_file)}` };
  }
  if (kind === 'srv') {
    if (!permsFor(d).share_service_reports) fail(403, 'Service reports are not shared with your dealership', 'DEALER_FEATURE_OFF');
    const t = ownTicket(d, id); const ap = approvedReport(t.id); if (!ap) fail(404, 'The service report is not approved yet', 'NOT_FOUND');
    audit(user.id, 'dealer_document_downloaded', 'service_complaint', t.id, { dealer_id: d.id, kind: 'service_report', version: ap.version });
    return { type: 'html', html: serviceReportHtml(t, ap), name: `Service_report_${t.id}.html` };
  }
  if (kind === 'file') { const f = db.prepare('SELECT * FROM dealer_files WHERE id = ? AND dealer_id = ? AND COALESCE(dealer_visible, 1) = 1').get(id, d.id); if (!f) fail(404, 'Document not found', 'NOT_FOUND'); audit(user.id, 'dealer_document_downloaded', 'dealer', d.id, { key }); return { type: 'file', path: f.file_path, stored: f.stored_name, dealer_id: d.id, name: f.original_name }; }
  if (kind === 'quote') { if (!canQuotePdf(d)) fail(403, 'Quotation documents are not shared with your dealership', 'DEALER_FEATURE_OFF'); const q = ownQuote(d, id);
    if (!(quoteRows(d).find((x) => x.id === q.id) || {}).pdf) fail(409, 'A revised version of this quotation is being prepared; the PDF is available again once Technopac sends it', 'REVISION_IN_PROGRESS'); audit(user.id, 'dealer_document_downloaded', 'quotation', q.id, { dealer_id: d.id }); return { type: 'quote', id: q.id }; }
  if (kind === 'oc') { if (!canOcPdf(d)) fail(404, 'Document not found', 'NOT_FOUND'); const c = db.prepare('SELECT * FROM order_confirmations WHERE id = ?').get(id); if (!c) fail(404, 'Document not found', 'NOT_FOUND'); ownOrder(d, c.order_id); audit(user.id, 'dealer_document_downloaded', 'order', c.order_id, { dealer_id: d.id }); return { type: 'oc', row: c }; }
  const u = db.prepare('SELECT * FROM dealer_uploads WHERE id = ? AND dealer_id = ?').get(id, d.id); if (!u) fail(404, 'Document not found', 'NOT_FOUND');
  return { type: 'upload', path: u.path, name: u.original_name, mime: u.mime };
}
function documents(user, q = {}) { const d = me(user); const s = low(q.search); let rows = documentRows(d); if (s) rows = rows.filter((x) => [x.name, x.kind, x.related].some((y) => low(y).includes(s))); return paginate(rows, q); }
function announcements(user) { return { rows: announcementRows(me(user)) }; }
function announcementFile(user, id) { const d = me(user); if (!permsFor(d).allow_tech_docs) fail(403, 'Documents and brochures are not shared with your dealership', 'DEALER_FEATURE_OFF'); const a = db.prepare("SELECT * FROM dealer_announcements WHERE id = ? AND status = 'published'").get(Number(id)); if (!a || !targets(a, d) || !a.file_path) fail(404, 'Not found', 'NOT_FOUND'); return a; }

/* ------------------------------------------------------------------ profile */
const PROFILE_DIRECT = ['contact_person'];
const PROFILE_APPROVAL = ['name', 'legal_name', 'email', 'phone', 'address', 'city', 'state', 'gst_number', 'territory'];
function profile(user) {
  const d = me(user); const rep = d.assigned_sales_rep_id ? db.prepare('SELECT name, email, business_mobile_number AS phone FROM users WHERE id = ?').get(d.assigned_sales_rep_id) : null;
  const nm = names();
  return { dealer_id: d.id, business_name: d.legal_name || d.name, dealer_name: d.name, type: d.type, contact_person: d.contact_person, email: d.email, phone: d.phone, address: d.address, city: d.city, state: d.state, territory: d.territory || d.state,
    category: d.category || d.type, status: d.status, gst_number: d.gst_number, products: String(d.assigned_products || '').split(',').map((s) => s.trim()).filter(Boolean), agreement_end: d.agreement_end_date || null,
    representative: repCard(d, rep), login: { name: user.name, email: user.email },
    requests: db.prepare('SELECT * FROM dealer_profile_requests WHERE dealer_id = ? ORDER BY id DESC').all(d.id).map((r) => ({ ...r, changes: JSON.parse(r.changes), decided_by_name: nm.get(r.decided_by) || null })),
    direct_fields: PROFILE_DIRECT, approval_fields: PROFILE_APPROVAL };
}
function updateProfile(user, body = {}) {
  const d = me(user);
  for (const k of ['status', 'assigned_sales_rep_id', 'commission_rate', 'credit_limit', 'assigned_products', 'category', 'payment_terms', 'tier', 'dealer_id', 'permissions']) if (body[k] !== undefined) fail(403, 'Dealers cannot change their status, territory, permissions, products or commercial terms', 'DEALER_FIELD_NOT_ALLOWED');
  const direct = {}; const approval = {};
  for (const k of PROFILE_DIRECT) if (body[k] !== undefined && txt(body[k], 100) !== (d[k] || '')) direct[k] = txt(body[k], 100);
  for (const k of PROFILE_APPROVAL) if (body[k] !== undefined && txt(body[k], 300) !== String(d[k] == null ? '' : d[k])) approval[k] = txt(body[k], 300);
  if (approval.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(approval.email)) fail(400, 'Enter a valid email');
  if (approval.phone && digits(approval.phone).length < 10) fail(400, 'Enter a 10-digit phone number');
  if (!Object.keys(direct).length && !Object.keys(approval).length) fail(400, 'Nothing changed');
  if (Object.keys(direct).length) { db.prepare(`UPDATE dealers SET ${Object.keys(direct).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(direct), d.id); audit(user.id, 'dealer_profile_updated', 'dealer', d.id, { old: Object.fromEntries(Object.keys(direct).map((k) => [k, d[k]])), new: direct }); }
  let reqId = null;
  if (Object.keys(approval).length) {
    if (db.prepare("SELECT id FROM dealer_profile_requests WHERE dealer_id = ? AND status = 'pending'").get(d.id)) fail(409, 'A profile change request is already waiting for approval', 'PROFILE_REQUEST_PENDING');
    reqId = db.prepare('INSERT INTO dealer_profile_requests (dealer_id, changes, reason, status, requested_by, created_at) VALUES (?,?,?,?,?,?)').run(d.id, JSON.stringify(Object.fromEntries(Object.entries(approval).map(([k, v]) => [k, { old: d[k] == null ? null : d[k], new: v }]))), txt(body.reason, 300) || null, 'pending', user.id, Date.now()).lastInsertRowid;
    audit(user.id, 'dealer_profile_change_requested', 'dealer', d.id, { request_id: reqId, fields: Object.keys(approval) });
    ring([...adminIds(), d.assigned_sales_rep_id], `dlprof:${reqId}`, `Profile change request: dealer ${d.name}`, `Fields: ${Object.keys(approval).join(', ')}. Approve in Dealer admin › Profile changes.`, null);
  }
  return { updated: Object.keys(direct), pending_approval: Object.keys(approval), request_id: reqId, profile: profile(user) };
}

/* ------------------------------------------------------------------ notifications to dealers (event watch) */
const dealerUsers = (d) => db.prepare('SELECT id FROM users WHERE dealer_id = ? AND is_active = 1').all(d.id).map((r) => r.id);
const adminIds = () => db.prepare("SELECT id FROM users WHERE tier = 'super_admin' AND is_active = 1").all().map((r) => r.id);
function insideSales(state) {
  const all = db.prepare("SELECT id, state FROM users WHERE tier = 'inside_sales' AND is_active = 1").all();
  const local = all.filter((u) => state && low(u.state) === low(state));
  return (local.length ? local : all).map((u) => u.id);
}
function supportIds(state) {
  const all = db.prepare("SELECT id, state FROM users WHERE tier IN ('support','service_manager') AND is_active = 1").all();
  const local = all.filter((u) => state && low(u.state) === low(state));
  return (local.length ? local : all).map((u) => u.id);
}
/**
 * 19 Dec 2026 (owner decision D-2): who answers a dealer message. Sales questions (enquiry, quotation, order, customer):
 * the enquiry's Sales Engineer and the dealer's Technopac representative. Service questions: the service desk of the
 * state; AMC questions: the AMC coordinator of the state; spare parts: Stores. A duplicate check (DCL-) goes to Inside
 * Sales. Managers with the Dealer management edit right keep answering everything (services/dealer-admin.js).
 */
const MSG_TOPICS = { sales: 'Sales / order', service: 'Service', amc: 'AMC', spares: 'Spare parts' };
function topicFor(type, kind, asked) {
  if (type === 'service') return 'service';
  if (type === 'spare') return 'spares';
  if (['order', 'customer'].includes(type) && MSG_TOPICS[asked]) return asked;
  return 'sales';
}
function messageContext(d, type, id) {
  const lead = (lid) => (lid ? db.prepare('SELECT id, owner_id, state FROM leads WHERE id = ?').get(String(lid)) : null);
  let l = null; let state = d.state || null; let claim = false;
  try {
    if (type === 'enquiry') { if (String(id || '').startsWith('DCL-')) claim = true; else l = lead(id); }
    else if (type === 'quotation') l = lead((db.prepare('SELECT lead_id FROM quotations WHERE id = ?').get(String(id)) || {}).lead_id);
    else if (type === 'order') l = lead((db.prepare('SELECT lead_id FROM orders WHERE id = ?').get(String(id)) || {}).lead_id);
    else if (type === 'service') { const t = db.prepare('SELECT lead_id, state FROM service_complaints WHERE id = ?').get(String(id)) || {}; l = lead(t.lead_id); state = t.state || state; }
    else if (type === 'spare') l = lead((db.prepare('SELECT lead_id FROM dealer_requests WHERE id = ?').get(String(id)) || {}).lead_id);
    else if (type === 'customer') { const g = [...customerGroups(d).values()].find((x) => x.key === String(id)); if (g && g.leads.length) l = lead(g.leads[g.leads.length - 1].id); }
  } catch (_) { /* record gone: fall back to the dealership */ }
  return { leadId: l ? l.id : null, owner: l ? l.owner_id : null, state: (l && l.state) || state, claim };
}
const tierIds = (tiers, state) => {
  const all = db.prepare(`SELECT id, state, access_scope FROM users WHERE tier IN (${tiers.map(() => '?').join(',')}) AND is_active = 1`).all(...tiers);
  const local = all.filter((u) => state && (low(u.state) === low(state)));
  return (local.length ? local : all).map((u) => u.id);
};
/** State Heads of a state (falls back to the Super Admins when the state has none). */
function stateHeads(state) {
  const ids = db.prepare("SELECT id, state FROM users WHERE tier = 'state_head' AND is_active = 1").all().filter((u) => state && low(u.state) === low(state)).map((u) => u.id);
  return ids.length ? ids : adminIds();
}
function messageResponders(d, m) {
  const ctx = messageContext(d, m.entity_type, m.entity_id); const topic = m.topic || topicFor(m.entity_type, m.kind);
  const ids = ctx.claim ? insideSales(ctx.state) : topic === 'service' ? supportIds(ctx.state) : topic === 'amc' ? tierIds(['amc_coordinator'], ctx.state)
    : topic === 'spares' ? tierIds(['purchase_stores'], null)
    : m.kind === 'delivery_issue' ? deliveryIssueTeam(m.category || dealerMsgCategory(m), ctx)
    : m.kind === 'delivery_ack' ? [...dispatchStaff(), ctx.owner]
    : [d.assigned_sales_rep_id, ctx.owner];
  const out = [...new Set(ids.filter(Boolean).map(Number))];
  if (out.length) return out;
  // 23 Dec 2026 (dealer routing audit): nobody owns it (no engineer on the enquiry, no representative for the dealer, or no
  // one in that team for the state). A sales question goes to Inside Sales of the state; anything else, or a state without
  // Inside Sales, to the Super Admin - never to nobody.
  const fallback = !['service', 'amc', 'spares'].includes(topic) ? insideSales(ctx.state || d.state) : [];
  return [...new Set((fallback.length ? fallback : adminIds()).filter(Boolean).map(Number))];
}
// 23 Dec 2026 (owner decision G): delivery issue routing. Damage -> Support + Production; missing components -> Stores +
// Production; wrong machine / delay / transport documents -> Production; missing invoice -> Accounts; anything else -> the
// Sales Engineer. The assigned engineer is notified of every issue (postMessage) and may answer it. Older issues saved
// without a category keep their earlier routing (the engineer, the dealer's rep and the service desk).
const dealerMsgCategory = (m) => { if (!m || !m.id) return null; try { return (db.prepare('SELECT category FROM dealer_messages WHERE id = ?').get(m.id) || {}).category || null; } catch (_) { return null; } };
const productionIds = () => db.prepare("SELECT id FROM users WHERE tier = 'production' AND is_active = 1").all().map((r) => r.id);
function dispatchStaff() {
  const ids = productionIds(); if (ids.length) return ids;
  try { const r = require('./rbac-discount-engine'); return db.prepare("SELECT * FROM users WHERE is_active = 1 AND tier NOT IN ('dealer','dealer_partner','crm_admin','super_admin')").all().filter((u) => r.checkModulePermission(u, 'dispatch_installation', 'E')).map((u) => u.id); } catch (_) { return []; }
}
function deliveryIssueTeam(category, ctx) {
  const prod = dispatchStaff();
  if (category === 'damaged') return [...supportIds(ctx.state), ...prod, ctx.owner];
  if (category === 'missing_components') return [...tierIds(['purchase_stores'], null), ...prod, ctx.owner];
  if (['wrong_machine', 'delay', 'transport_docs'].includes(category)) return [...prod, ctx.owner];
  if (category === 'missing_invoice') return [...tierIds(['accounts'], ctx.state), ctx.owner];
  if (category === 'other') return [ctx.owner];
  return [ctx.owner, ...supportIds(ctx.state)]; // saved before 23 Dec 2026 without a category
}
function ring(ids, key, title, message, leadId) {
  const { insertNotification } = require('../routes/notifications'); let n = 0;
  for (const uid of [...new Set(ids.filter(Boolean).map(Number))]) { try { if (insertNotification('order_event', 0, { entity_id: `${key}:${uid}`, lead_id: leadId || null, user_id: uid, due_at: null, title, message })) n++; } catch (_) { /* best effort */ } }
  return n;
}
function watchSet(d, type, id, state) { db.prepare('INSERT INTO dealer_watch (dealer_id, entity_type, entity_id, state, updated_at) VALUES (?,?,?,?,?) ON CONFLICT(dealer_id, entity_type, entity_id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at').run(d.id, type, String(id), String(state), Date.now()); }
const EVENT_TEXT = {
  enquiry: { assigned: 'Your enquiry is being reviewed by Technopac', qualified: 'Your enquiry has been qualified', quotation_shared: 'A quotation has been prepared', converted: 'Your enquiry became an order', lost: 'Your enquiry was closed', on_hold: 'Your enquiry is on hold' },
  quotation: { new: 'Quotation shared', revised: 'Quotation revised' },
  order: { confirmed: 'Order confirmed', production: 'Production status changed', ready: 'Order ready for dispatch', dispatched: 'Order dispatched', delivered: 'Delivery recorded' },
};
/** Compare what the dealer last saw with the internal records and notify once per change. First sight is silent. */
function syncEvents(d) {
  ensureSchema();
  const users = dealerUsers(d); if (!users.length) return 0;
  const seen = new Map(db.prepare('SELECT entity_type, entity_id, state FROM dealer_watch WHERE dealer_id = ?').all(d.id).map((r) => [`${r.entity_type}|${r.entity_id}`, r.state]));
  const first = !db.prepare('SELECT 1 FROM dealer_watch WHERE dealer_id = ? LIMIT 1').get(d.id);
  let sent = 0;
  const change = (type, id, state, title, msg, leadId) => {
    const k = `${type}|${id}`; const prev = seen.get(k);
    if (prev === String(state)) return;
    watchSet(d, type, id, state);
    if (first || (prev === undefined && ['enquiry', 'service', 'spare'].includes(type))) return; // the dealer created those and was told already
    sent += ring(users, `dlev:${type}:${id}:${state}`, title, msg, leadId);
  };
  for (const e of enquiryRows(d)) change('enquiry', e.id, e.stage, `${EVENT_TEXT.enquiry[e.stage] || 'Enquiry updated'}: ${e.id}`, `${e.customer}: ${e.stage_label}`, null);
  for (const q of quoteRows(d)) change('quotation', q.id, `v${q.version}`, `${q.version > 1 ? EVENT_TEXT.quotation.revised : EVENT_TEXT.quotation.new}: ${q.id}`, `${q.customer}: ${q.item || ''} (version ${q.version})`, null);
  // Customer response on a sent quotation (accepted / declined / converted): first sight is silent, a change notifies.
  for (const q of quoteRows(d)) {
    const k = `quote_response|${q.id}`; const prev = seen.get(k); const now = q.status;
    if (prev === now) continue; watchSet(d, 'quote_response', q.id, now);
    if (first || prev === undefined || !['accepted', 'won', 'rejected', 'expired'].includes(now)) continue;
    sent += ring(users, `dlev:quote_response:${q.id}:${now}`, `Customer response updated: ${q.id}`, `${q.customer}: ${q.status_label}`, null);
  }
  for (const o of orderRows(d)) {
    const s = o.dispatch_status === 'delivered' ? 'delivered' : o.dispatch_status === 'in_transit' ? 'dispatched' : o.dispatch_status === 'ready' ? 'ready' : ['Production started', 'Production in progress', 'Quality inspection'].includes(o.progress) ? `production:${o.progress}` : 'confirmed';
    change('order', o.id, s, `${EVENT_TEXT.order[s.split(':')[0]] || 'Order updated'}: ${o.id}`, `${o.customer}: ${o.progress}${o.dispatch && o.dispatch.reference ? ` · LR ${o.dispatch.reference}` : ''}`, null);
  }
  for (const t of serviceRows(d)) change('service', t.id, t.status, `Service request updated: ${t.id}`, `${t.customer}: ${t.status_label}${t.visit_date ? ` (visit ${t.visit_date})` : ''}`, null);
  for (const r of requestRows(d).filter((x) => x.type === 'spare_parts')) change('spare', r.id, r.status_key || 'submitted', `Spare parts request updated: ${r.id}`, `${r.part_name || ''}: ${r.status}${r.status_detail ? `. ${r.status_detail}` : ''}`, null);
  // AMC enquiries (12 Dec 2026): a decision on a new AMC request already reaches the dealer login that raised it (routes/amc.js),
  // so that login is skipped here; the dealership's other logins and every renewal step are notified once.
  for (const r of amcRows(d)) {
    const k = `amc|${r.id}`; const prev = seen.get(k); if (prev === r.status) continue; watchSet(d, 'amc', r.id, r.status);
    if (first || prev === undefined) continue;
    const by = (db.prepare('SELECT requested_by FROM dealer_requests WHERE id = ?').get(r.id) || {}).requested_by;
    const to = r.kind === 'new' && ['contract_created', 'declined'].includes(r.status) ? users.filter((u) => Number(u) !== Number(by)) : users;
    sent += ring(to, `dlev:amc:${r.id}:${r.status}`, `AMC enquiry updated: ${r.id}`, `${r.customer}: ${r.status_label}${r.status_detail ? `. ${r.status_detail}` : ''}`, null);
  }
  for (const x of documentRows(d).filter((y) => !y.key.startsWith('up-'))) change('document', x.key, 'shared', `Document shared: ${x.name}`, `${x.kind}${x.related ? ` · ${x.related}` : ''}`, null);
  return sent;
}
/**
 * 19 Dec 2026 (owner decision D-4): reminders and escalation for dealer items nobody has dealt with. After
 * remind_after_working_days (default 1) the responsible people get ONE reminder; after escalate_after_working_days
 * (default 2) their supervisor gets ONE escalation. Working days skip Sundays and company holidays. Each item and stage is
 * sent once (dealer_followups); an item that is answered, decided or picked up leaves the list, so nothing more is sent.
 *   dealer message (open)        responders (D-2)            -> State Head (sales) / Service Manager (service, AMC) / Super Admin (spares)
 *   duplicate check (pending)    Inside Sales of the state   -> State Head
 *   duplicate check (disputed)   State Head                  -> Super Admin
 *   profile change (pending)     Super Admin + dealer's rep  -> State Head
 *   quotation request (new)      enquiry owner + dealer's rep -> State Head
 */
const companyOff = (date) => { try { return require('./working-days').isOff(null, date); } catch (_) { return new Date(`${date}T00:00:00Z`).getUTCDay() === 0; } };
function addWorkingDays(ts, n) { let t = Number(ts) || 0; let left = Number(n) || 0; for (let i = 0; i < 90 && left > 0; i += 1) { t += DAY; if (!companyOff(istDay(t))) left -= 1; } return t; }
function followupItems() {
  const items = []; const dl = new Map(db.prepare('SELECT * FROM dealers').all().map((d) => [d.id, d]));
  const svcBoss = (state) => { const ids = tierIds(['service_manager'], state); return ids.length ? ids : adminIds(); };
  for (const m of db.prepare("SELECT * FROM dealer_messages WHERE from_dealer = 1 AND status = 'open'").all()) {
    const d = dl.get(m.dealer_id); if (!d) continue;
    const topic = m.topic || topicFor(m.entity_type, m.kind); const ctx = messageContext(d, m.entity_type, m.entity_id);
    items.push({ type: 'msg', id: String(m.id), since: m.created_at, lead: ctx.leadId, what: `${MSG_KINDS[m.kind] || 'Message'} from dealer ${d.name} (${m.entity_type} ${m.entity_id || ''})`.trim(),
      remind: messageResponders(d, m), escalate: ctx.claim || topic === 'sales' ? stateHeads(ctx.state) : ['service', 'amc'].includes(topic) ? svcBoss(ctx.state) : adminIds() });
  }
  for (const c of db.prepare("SELECT * FROM dealer_enquiry_claims WHERE status IN ('pending','disputed')").all()) {
    const d = dl.get(c.dealer_id); if (!d) continue; let p = {}; try { p = JSON.parse(c.payload); } catch (_) { p = {}; } const state = p.state || d.state;
    if (c.status === 'pending') items.push({ type: 'claim', id: c.id, since: c.created_at, lead: c.matched_lead_id, what: `Duplicate check ${c.id} from dealer ${d.name}`, remind: insideSales(state), escalate: stateHeads(state) });
    else items.push({ type: 'claimsh', id: c.id, since: c.escalated_at || c.created_at, lead: c.matched_lead_id, what: `Dealer ownership dispute ${c.id} (${d.name})`, remind: stateHeads(state), escalate: adminIds() });
  }
  // 23 Dec 2026 (dealer QA DEF-05): a spare parts request nobody has picked up (still "Submitted") reminds Stores, then
  // escalates to the state's Service Manager (Super Admin when the state has none).
  for (const r of db.prepare("SELECT * FROM dealer_requests WHERE type = 'spare_parts' AND COALESCE(status, 'submitted') = 'submitted'").all()) {
    const d = dl.get(r.dealer_id); if (!d) continue; const l = r.lead_id ? db.prepare('SELECT state FROM leads WHERE id = ?').get(r.lead_id) : null;
    items.push({ type: 'spare', id: r.id, since: r.requested_at, lead: r.lead_id || null, what: `Spare parts request ${r.id} from dealer ${d.name}`, remind: tierIds(['purchase_stores'], null), escalate: svcBoss((l && l.state) || d.state) });
  }
  for (const r of db.prepare("SELECT * FROM dealer_profile_requests WHERE status = 'pending'").all()) {
    const d = dl.get(r.dealer_id); if (!d) continue;
    items.push({ type: 'profile', id: String(r.id), since: r.created_at, lead: null, what: `Profile change request from dealer ${d.name}`, remind: [...adminIds(), d.assigned_sales_rep_id], escalate: stateHeads(d.state) });
  }
  for (const r of db.prepare("SELECT * FROM dealer_requests WHERE type = 'quotation'").all()) {
    const d = dl.get(r.dealer_id); if (!d) continue; let key = 'requested'; try { key = quoteRequestTrack(d, r).key; } catch (_) { key = 'requested'; }
    if (key !== 'requested') continue; const l = db.prepare('SELECT id, owner_id, state, status FROM leads WHERE id = ?').get(r.lead_id); if (!l || ['won', 'lost'].includes(l.status)) continue;
    items.push({ type: 'quotereq', id: r.id, since: r.requested_at, lead: l.id, what: `Quotation request ${r.id} from dealer ${d.name} (${l.id})`, remind: l.owner_id ? [l.owner_id, d.assigned_sales_rep_id] : [...insideSales(l.state), d.assigned_sales_rep_id], escalate: stateHeads(l.state || d.state) });
  }
  return items;
}
function runFollowups(now = Date.now()) {
  ensureSchema(); const rules = portalSettings().rules; if (!rules.reminders_on) return { reminded: 0, escalated: 0, off: true };
  const mark = db.prepare('INSERT OR IGNORE INTO dealer_followups (item_type, item_id, stage, sent_to, sent_at) VALUES (?,?,?,?,?)');
  const tab = (t) => (t === 'claim' || t === 'claimsh' ? 'claim' : t === 'profile' ? 'profile' : t === 'msg' ? 'msg' : 'lead');
  let reminded = 0; let escalated = 0;
  for (const it of followupItems()) {
    const since = Number(it.since) || now;
    const stages = [['remind', rules.remind_after_working_days, it.remind], ['escalate', rules.escalate_after_working_days, it.escalate]];
    for (const [stage, days, to] of stages) {
      if (now < addWorkingDays(since, days)) continue;
      const ids = [...new Set((to || []).filter(Boolean).map(Number))]; if (!ids.length) continue;
      if (mark.run(it.type, it.id, stage, ids.join(','), now).changes !== 1) continue; // already sent: never twice
      const title = stage === 'remind' ? `Reminder: ${it.what}` : `Escalation: ${it.what}`;
      const msg = stage === 'remind' ? `Waiting for more than ${days} working day${days > 1 ? 's' : ''}. Please answer or decide it.` : `Not dealt with in ${days} working days. Please follow it up with the responsible person.`;
      ring(ids, `dlfu:${tab(it.type)}-${it.type}-${it.id}-${stage}`, title, msg, it.lead || null);
      audit(null, stage === 'remind' ? 'dealer_followup_reminder' : 'dealer_followup_escalation', 'dealer', `${it.type}:${it.id}`, { to: ids, after_working_days: days });
      if (stage === 'remind') reminded += 1; else escalated += 1;
    }
  }
  return { reminded, escalated };
}
function runDealerSweep() {
  ensureSchema(); let n = 0; for (const d of db.prepare("SELECT * FROM dealers WHERE status = 'active'").all()) { try { n += syncEvents(d); } catch (e) { /* one dealer must not stop the rest */ } }
  let fu = { reminded: 0, escalated: 0 }; try { fu = runFollowups(); } catch (e) { console.error('[dealer-portal] follow-ups', e.message); }
  return { sent: n, ...fu };
}

/* ------------------------------------------------------------------ product catalogue (12 Dec 2026) */
// From the approved product master (product_price_list): names, families, descriptions and the machine-fit ranges that
// the sales team already maintains. Never prices, costs or margins. Brochures are the Super Admin's dealer announcements
// of kind "brochure" / "new product" / "product update" with a file. No images exist in the master: the screen says so.
/** The approved Product Resource Library record linked to a price-list machine (null when none is approved). */
function libraryMachine(priceListId) {
  try {
    const m = db.prepare("SELECT * FROM rl_machines WHERE price_list_id = ? AND status = 'approved' AND approved_version > 0 ORDER BY approved_at DESC LIMIT 1").get(priceListId);
    return m ? { id: m.id, name: m.name, fields: require('./resource-library').approvedFields(m.id).filter((x) => !['ai_draft', 'list'].includes(x.kind)) } : null;
  } catch (_) { return null; }
}
/** Brochure PDF of an approved library machine that is in this dealer's catalogue. */
async function catalogueBrochure(user, machineId) {
  const d = me(user); const perms = permsFor(d);
  if (!perms.show_catalogue || !perms.allow_tech_docs) fail(403, 'Brochures are not shared with your dealership', 'DEALER_FEATURE_OFF');
  const rows = catalogue(user, {}).rows; const ok = rows.some((r) => r.brochure === `/api/dealer-portal/catalogue/${Number(machineId)}/brochure`);
  if (!ok) fail(404, 'Brochure not found', 'NOT_FOUND');
  const f = await require('./resource-pdf').machineBrochure(null, Number(machineId)); // generated by the system, not by the dealer login
  audit(user.id, 'dealer_brochure_downloaded', 'dealer', d.id, { machine_id: Number(machineId), file: f.id });
  return { path: require('../config/uploads').readPath(...String(f.file_path).split('/')), name: `${String(f.title || 'Brochure').replace(/[^A-Za-z0-9._ -]+/g, '_').slice(0, 80)}.pdf` };
}
function catalogue(user, q = {}) {
  const d = me(user); const perms = permsFor(d);
  if (!perms.show_catalogue) fail(403, 'The product catalogue is not enabled for your dealership', 'NO_CATALOGUE');
  let rows = [];
  try {
    rows = db.prepare("SELECT * FROM product_price_list WHERE is_active = 1 AND COALESCE(transaction_type, 'machine_quotation') = 'machine_quotation' ORDER BY category, product_name").all();
  } catch (_) { rows = []; }
  const allowed = String(d.assigned_products || '').split(',').map((x) => low(x)).filter(Boolean);
  if (allowed.length) rows = rows.filter((r) => allowed.some((a) => low(r.product_name).includes(a) || low(r.category).includes(a) || a.includes(low(r.product_name))));
  const search = low(q.search); if (search) rows = rows.filter((r) => [r.product_name, r.category, r.description, r.product_code].some((x) => low(x).includes(search)));
  if (q.family) rows = rows.filter((r) => low(r.category) === low(q.family));
  const list = (v) => String(v || '').split(/[,;|]/).map((x) => x.trim()).filter(Boolean);
  const specs = (r) => {
    const out = [];
    if (r.fit_pack_min != null || r.fit_pack_max != null) out.push(['Pack size', `${r.fit_pack_min != null ? r.fit_pack_min : ''}${r.fit_pack_min != null && r.fit_pack_max != null ? '–' : ''}${r.fit_pack_max != null ? r.fit_pack_max : ''} ${r.fit_pack_unit || ''}`.trim()]);
    if (r.fit_speed_max != null) out.push(['Speed', `up to ${r.fit_speed_max} packs / min`]);
    if (r.fit_product_types) out.push(['Products', list(r.fit_product_types).join(', ')]);
    if (r.fit_pack_styles) out.push(['Pack styles', list(r.fit_pack_styles).join(', ')]);
    if (r.fit_automation) out.push(['Automation', list(r.fit_automation).join(', ')]);
    return out;
  };
  const brochures = !perms.allow_tech_docs ? [] : announcementRows(d).filter((a) => a.file && ['brochure', 'new_product', 'product_update', 'technical'].includes(a.kind));
  const families = [...new Set(rows.map((r) => r.category || 'Machines'))];
  // 23 Dec 2026 (dealer QA DEF-03): the APPROVED Product Resource Library content of each machine (photo, specifications,
  // description, brochure PDF) fills the catalogue automatically - Marketing no longer re-uploads brochures as
  // announcements. Only machines the content approver has approved; held / AI-draft fields are never included; no prices.
  const rl = (r) => libraryMachine(r.id);
  const out = rows.map((r) => {
    const m = rl(r); const f = m ? m.fields : [];
    const libSpecs = f.filter((x) => x.kind === 'spec' && x.value).map((x) => [x.label, String(x.value)]);
    const own = specs(r); const seen = new Set(own.map(([k]) => low(k)));
    const desc = r.description || (f.find((x) => x.key === 'description') || {}).value || (f.find((x) => x.key === 'purpose') || {}).value || null;
    return { code: r.product_code, name: r.product_name, family: r.category || 'Machines', description: desc, specs: [...own, ...libSpecs.filter(([k]) => !seen.has(low(k)))],
      image: m ? ((f.find((x) => x.kind === 'image' && /^https?:\/\//i.test(String(x.value))) || {}).value || null) : null,
      brochure: (brochures.find((b) => low(b.title).includes(low(r.product_name))) || {}).file || (m && perms.allow_tech_docs ? `/api/dealer-portal/catalogue/${m.id}/brochure` : null),
      approved_content: !!m };
  });
  return {
    families,
    rows: out,
    brochures: brochures.map((b) => ({ id: b.id, title: b.title, file: b.file, file_name: b.file_name, published_at: b.published_at })),
    missing: [...(out.some((r) => r.image) ? [] : ['Machine photographs are not approved in the Product Resource Library yet.']), ...(out.some((r) => r.specs.length) ? [] : ['Machine specifications have not been approved in the Product Resource Library or entered in the product master yet.'])],
  };
}

/* ------------------------------------------------------------------ reports (12 Dec 2026) */
// Dealer-specific reports over the same rows as the lists (so they always agree with the screens). Conversion is shown
// as counts (owner decision 17 Nov 2026: no percentages). No commission, incentive or settlement figures.
const REPORTS = {
  enquiries: 'Enquiry report', status: 'Enquiry status report', quotations: 'Quotation report', orders: 'Confirmed order report',
  dispatch: 'Dispatch report', service: 'Service request report', conversion: 'Enquiry-to-order conversion',
};
function reportData(d, key, q) {
  const p = period(q); const perms = permsFor(d);
  const E = enquiryRows(d).filter((e) => inP(e.submitted_at, p));
  const EC = [...claimListRows(d).filter((c) => inP(c.submitted_at, p)), ...E]; // same rows as My Enquiries (DEF-07)
  if (key === 'enquiries') return { head: ['Enquiry', 'Customer', 'City', 'Machine / requirement', 'Registered', 'Stage'], rows: EC.map((e) => [e.id, e.customer, e.city || '', e.product_category || '', istDay(e.submitted_at), e.stage_label]) };
  if (key === 'status') { const m = new Map(); for (const e of EC) m.set(e.stage_label, (m.get(e.stage_label) || 0) + 1); return { head: ['Stage', 'Enquiries'], rows: [...m.entries()].sort((a, b) => b[1] - a[1]) }; }
  if (key === 'quotations') return { head: ['Quotation', 'Customer', 'Machine', ...(perms.show_prices ? ['Amount (incl. GST)'] : []), 'Sent', 'Version', 'Status'], rows: quoteRows(d).filter((x) => inP(x.sent_at, p)).map((x) => [x.id, x.customer, x.item || '', ...(perms.show_prices ? [x.price != null ? Math.round(x.price) : ''] : []), istDay(x.sent_at), x.version, x.status_label]) };
  if (key === 'orders') return { head: ['Order', 'Customer', 'Machine', 'Order date', 'Status'], rows: orderRows(d).filter((o) => inP(o.order_date, p)).map((o) => [o.id, o.customer, o.item || '', o.order_date ? istDay(o.order_date) : '', customerOrderStatus(o)[1]]) };
  if (key === 'dispatch') return { head: ['Order', 'Customer', 'Machine', 'Dispatch status', 'Dispatched on', 'LR / tracking', 'Delivered on'], rows: orderRows(d).filter((o) => inP(o.order_date, p) || (o.dispatch && inP(o.dispatch.date, p))).map((o) => [o.id, o.customer, o.item || '', o.dispatch_label, o.dispatch && o.dispatch.date ? istDay(o.dispatch.date) : '', o.dispatch ? (o.dispatch.reference || '') : '', (() => { const x = deliveryDate(d, o.id); return x ? istDay(x) : ''; })()]) };
  if (key === 'service') return { head: ['Request', 'Customer', 'Machine', 'Issue', 'Raised', 'Status'], rows: serviceRows(d).filter((s) => inP(s.submitted_at, p)).map((s) => [s.id, s.customer, s.product || '', s.category || '', istDay(s.submitted_at), s.status_label]) };
  if (key === 'conversion') {
    // Cohort = the enquiries registered in the period; each is followed to its quotation and confirmed order whenever
    // they happened. Counts of distinct enquiries, never one total divided by an unrelated one.
    const cohort = new Set(E.map((e) => e.id));
    const quoted = new Set(quoteRows(d).filter((x) => cohort.has(x.lead_id)).map((x) => x.lead_id));
    const ordered = new Set(orderRows(d).filter((o) => cohort.has(o.lead_id)).map((o) => o.lead_id));
    return { head: ['Step', 'Enquiries'], rows: [['Enquiries registered in the period', cohort.size], ['... of these with a quotation sent', quoted.size], ['... of these converted to a confirmed order', ordered.size]],
      note: 'Cohort: enquiries registered in the selected period, followed to today. Counts of distinct enquiries.' };
  }
  fail(404, 'Unknown report', 'NOT_FOUND'); return null;
}
function reports(user, q = {}) {
  const d = me(user); const key = REPORTS[q.report] ? q.report : 'enquiries';
  return { reports: Object.entries(REPORTS).map(([k, label]) => ({ key: k, label })), report: key, label: REPORTS[key], period: period(q)[2], can_export: !!permsFor(d).allow_export, ...reportData(d, key, q) };
}
function reportCsv(user, q = {}) {
  const d = me(user);
  if (!permsFor(d).allow_export) fail(403, 'Downloading reports is not enabled for your dealership', 'NO_EXPORT');
  const key = REPORTS[q.report] ? q.report : fail(404, 'Unknown report', 'NOT_FOUND');
  const r = reportData(d, key, q);
  const cell = (v) => { const t = String(v == null ? '' : v); return /^[=+\-@]/.test(t) ? `"'${t.replace(/"/g, '""')}"` : `"${t.replace(/"/g, '""')}"`; };
  audit(user.id, 'dealer_report_exported', 'dealer', d.id, { report: key, period: period(q)[2], rows: r.rows.length });
  return { name: `${key}-report-${istDay()}.csv`, csv: `\ufeff${[r.head, ...r.rows].map((row) => row.map(cell).join(',')).join('\r\n')}` };
}

/** Older single-call summary (kept for compatibility): GET /api/dealer-portal. */
function portal(user) {
  const d = me(user); syncEvents(d);
  // 23 Dec 2026 (R3-DEF-03): the same enquiry list as the dashboard, Enquiries and Reports (requests waiting for the duplicate check included).
  const L = [...claimListRows(d), ...enquiryRows(d)].map((e) => ({ ...e, company: e.customer, registered_at: e.submitted_at }));
  const Q = quoteRows(d); const O = orderRows(d); const R = requestRows(d); const docs = documentRows(d);
  const rep = d.assigned_sales_rep_id ? db.prepare('SELECT name, business_mobile_number AS phone, email FROM users WHERE id = ?').get(d.assigned_sales_rep_id) : null;
  let products = []; try { products = db.prepare("SELECT DISTINCT product FROM leads WHERE product IS NOT NULL AND product != '' ORDER BY product").all().map((r) => r.product).slice(0, 40); } catch (_) { products = []; }
  const assigned = String(d.assigned_products || '').split(',').map((s) => s.trim()).filter(Boolean);
  return {
    dealer: { id: d.id, name: d.name, type: d.type, state: d.state || null, contact: d.contact_person || null, products: assigned, agreement_end: d.agreement_end_date || null, sales_manager: repCard(d, rep) },
    kpis: { registered: L.length, under_review: L.filter((l) => ['submitted', 'duplicate_check'].includes(l.stage)).length, active: L.filter((l) => ['assigned', 'qualified', 'quotation_shared'].includes(l.stage)).length,
      won: L.filter((l) => l.stage === 'converted').length, quotations: Q.length, orders_open: O.filter((o) => o.dispatch_status !== 'delivered').length,
      requests_open: R.filter((r) => !['Closed', 'Resolved', 'Quotation sent', 'Not possible'].includes(r.status)).length, documents: docs.length },
    leads: L, quotations: Q, orders: O, requests: R, documents: docs, request_types: REQUEST_TYPES, issue_categories: ISSUE_CATEGORIES, products: assigned.length ? assigned : products, perms: permsFor(d),
  };
}

module.exports = {
  DELIVERY_ISSUES, dispatchStaff, catalogueBrochure, ensureSchema, DEALER_TIERS, REQUEST_TYPES, ISSUE_CATEGORIES, SPARE_STATUS, MSG_KINDS, DEFAULT_PERMS, me, portalSettings, permsFor, portal, dashboard, enquiries, enquiry, validateEnquiry, duplicateCheck,
  afterEnquiryCreated, claimEnquiry, returningCustomer, DEFAULT_RULES, cleanRules, customers, customerDetail, quotations, quotation, orders, order, dispatches, services, serviceDetail, createService, createSpare, createRequest, amcList, createAmc, AMC_KINDS, createQuoteRequest, quoteRequestsFor, machines, machineRows, invoices, invoiceRows, invoiceDocument, permissions, spares, postMessage,
  addUpload, documentFor, documents, announcements, announcementFile, profile, updateProfile, runDealerSweep, runFollowups, addWorkingDays, catalogue, reports, reportCsv, REPORTS, engineerFor, enquiryTimeline, syncEvents, leadIds, ring, dealerUsers, watchSet, MSG_TOPICS, topicFor, messageResponders, insideSales, stateHeads, adminIds, leadStage, ticketStatus, messagesFor, targets,
};
