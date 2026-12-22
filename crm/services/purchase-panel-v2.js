'use strict';

/**
 * Purchase / Stores / Spare Parts panel, completion layer (owner's brief, 12 Dec 2026; spec 2.13).
 *
 * The workflows already exist and are reused unchanged in their rules:
 *   services/purchase-panel.js   purchase requests (PR), purchase orders (PO), goods receipt (GRN) + inspection, vendors
 *   services/stores-plan.js      adjustments with approval, transfers, stock counts, GRN discrepancies, documents, rules
 *   services/inventory.js        the ONE stock ledger (postMovement) shared by Production, Service, AMC and Stores
 *   services/material-requests.js  Production material requests: review, issue, returns
 *   routes/spares.js / dealer-admin.js  service and dealer spare-part requests
 *
 * This layer adds what the brief's ten screens need and the old screen did not have: server-side paged lists with tabs
 * and filters, a dashboard whose every card opens the list that produced it, stock check / shortage figures, PO
 * amendment (back to approval, audited old -> new), in-transit transfers, issue / dispatch records with courier and
 * receipt acknowledgement, dealer spare dispatch from stock, PDF documents (PO, GRN, issue slip), notification
 * categories, extra reports, the Super Admin rules for this panel and an hourly sweep (delivery due / overdue, issues
 * and spare requests waiting). No second stock balance and no second purchasing system: every stock change still goes
 * through inventory.postMovement().
 */

const db = require('../db');

const DAY = 86400000;
const pp = () => require('./purchase-panel');
const sp = () => require('./stores-plan');
const inv = () => require('./inventory');
const fail = (status, message, extra) => { const e = new Error(message); e.status = status; if (extra) e.extra = extra; throw e; };
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const txt = (v, max = 1000) => String(v == null ? '' : v).trim().slice(0, max);
const lc = (v) => String(v || '').toLowerCase();
const perm = (user, mod, right) => { try { return require('./rbac-discount-engine').checkModulePermission(user, mod, right); } catch (_) { return false; } };
const mayExport = (u) => perm(u, 'purchase_inventory', 'X');
const isSA = (u) => !!u && (u.tier === 'super_admin' || u.role === 'admin');
const audit = (user, action, type, id, details) => { try { require('../routes/audit-log').audit(user ? user.id : null, action, type, id, details); } catch (_) { /* never block */ } };
const dateMs = (v) => { if (v === undefined || v === null || v === '') return null; const t = Date.parse(String(v).length === 10 ? `${v}T00:00:00+05:30` : v); return Number.isFinite(t) ? t : NaN; };
const istDay = (ms) => new Date(Number(ms) + 5.5 * 3600000).toISOString().slice(0, 10);

/* ------------------------------------------------------------------ schema (additive) */
let ready = false;
function ensure() {
  if (ready) return;
  pp().ensureSchema(); sp().ensureSchema(); inv().ensureSchema();
  const add = (table, col, type) => {
    try { if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`); } catch (_) { /* table made elsewhere */ }
  };
  add('purchase_requests', 'priority', "TEXT NOT NULL DEFAULT 'normal'");
  add('purchase_orders', 'revision', 'INTEGER NOT NULL DEFAULT 0');
  add('stock_transfers', 'status', "TEXT NOT NULL DEFAULT 'completed'");
  add('stock_transfers', 'received_by', 'INTEGER');
  add('stock_transfers', 'received_at', 'INTEGER');
  add('goods_receipts', 'client_key', 'TEXT'); // the same receipt sent twice (double click, retry) is recorded once
  db.exec(`
    CREATE TABLE IF NOT EXISTS stores_dispatches (
      id TEXT PRIMARY KEY, kind TEXT NOT NULL, ref_type TEXT NOT NULL, ref_id TEXT NOT NULL, part_id TEXT, qty REAL,
      recipient TEXT, address TEXT, courier TEXT, tracking TEXT, vehicle TEXT, status TEXT NOT NULL DEFAULT 'issued',
      notes TEXT, created_by INTEGER, created_at INTEGER NOT NULL, delivered_at INTEGER, ack_by TEXT, ack_note TEXT, ack_recorded_by INTEGER, ack_at INTEGER);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_stores_dispatch_ref ON stores_dispatches(ref_type, ref_id);
    CREATE TABLE IF NOT EXISTS purchase_order_amendments (
      id INTEGER PRIMARY KEY AUTOINCREMENT, po_id TEXT NOT NULL, revision INTEGER NOT NULL, reason TEXT NOT NULL, before_json TEXT NOT NULL,
      after_json TEXT NOT NULL, amended_by INTEGER NOT NULL, amended_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_po_amend_po ON purchase_order_amendments(po_id);
    CREATE INDEX IF NOT EXISTS idx_stock_mv_created ON stock_movements(created_at);
    CREATE INDEX IF NOT EXISTS idx_pr_status ON purchase_requests(status);
    CREATE INDEX IF NOT EXISTS idx_po_status ON purchase_orders(status);
    CREATE INDEX IF NOT EXISTS idx_grn_po ON goods_receipts(po_id);
  `);
  ready = true;
}

/* ------------------------------------------------------------------ rules (Super Admin, reason + audit) */
const RULES_KEY = 'purchase_panel_rules';
const DEFAULT_RULES = {
  delivery_reminder_days: 2, // notice this many days before a PO's expected delivery
  issue_overdue_days: 2, // approved material / spare not issued after this many days -> reminder
  spare_delay_days: 3, // spare request (service / dealer) waiting this many days -> reminder
  approval_reminder_days: 2, // PR / PO / adjustment waiting for approval this many days -> reminder to the approvers
  excess_receipt_pct: 0, // GRN: received above the PO quantity allowed up to this %, recorded as an excess for review (0 = refused)
  inspection_required: false, // GRN: every receipt waits for inspection before it enters stock
  transfer_in_transit: true, // transfers leave the source store first and are received at the destination
  escalation_user_ids: [], // extra people told about overdue deliveries and waiting approvals (besides approvers)
};
function rules() {
  try {
    const r = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(RULES_KEY);
    const v = r ? JSON.parse(r.value) : {};
    const out = { ...DEFAULT_RULES, ...v };
    out.escalation_user_ids = Array.isArray(out.escalation_user_ids) ? out.escalation_user_ids.map(Number).filter(Boolean) : [];
    return out;
  } catch (_) { return { ...DEFAULT_RULES }; }
}
const RANGES = { delivery_reminder_days: [0, 30], issue_overdue_days: [1, 60], spare_delay_days: [1, 60], approval_reminder_days: [1, 30], excess_receipt_pct: [0, 50] };
function saveRules(user, body = {}, reason) {
  if (!isSA(user)) fail(403, 'Only the Super Admin changes the Purchase / Stores rules');
  const cur = rules(); const next = { ...cur };
  for (const [k, [lo, hi]] of Object.entries(RANGES)) {
    if (body[k] === undefined || body[k] === '') continue;
    const v = Number(body[k]);
    if (!Number.isFinite(v) || v < lo || v > hi) fail(400, `${k.replace(/_/g, ' ')} must be between ${lo} and ${hi}`);
    next[k] = Math.round(v * 100) / 100;
  }
  for (const k of ['inspection_required', 'transfer_in_transit']) if (body[k] !== undefined) next[k] = body[k] === true || body[k] === 'true';
  if (body.escalation_user_ids !== undefined) {
    const ids = (Array.isArray(body.escalation_user_ids) ? body.escalation_user_ids : String(body.escalation_user_ids).split(/[\s,]+/)).map(Number).filter(Boolean);
    const ok = ids.filter((id) => db.prepare('SELECT 1 FROM users WHERE id = ? AND is_active = 1').get(id));
    if (ok.length !== ids.length) fail(400, 'An escalation person was not found or is inactive');
    next.escalation_user_ids = [...new Set(ok)].slice(0, 10);
  }
  db.prepare('INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES (?,?,?)').run(RULES_KEY, JSON.stringify(next), Date.now());
  audit(user, 'purchase_panel_rules_updated', 'settings', RULES_KEY, { before: cur, after: next, reason: reason || null });
  return next;
}
function settings(user) {
  if (!isSA(user)) fail(403, 'Only the Super Admin sees the Purchase / Stores rules');
  ensure();
  let poLimit = 0; try { poLimit = require('./ops-rules').getRules().purchase_po_limit; } catch (_) { poLimit = 0; }
  return {
    rules: rules(), stores: sp().rules(), po_limit: poLimit,
    approval: (() => { try { return require('./approval-policy').describe(); } catch (_) { return { mode: 'hierarchy' }; } })(),
    people: db.prepare("SELECT id, name, tier FROM users WHERE is_active = 1 AND tier IN ('purchase_stores','super_admin','accounts','production','service_manager') ORDER BY name").all(),
  };
}

/* ------------------------------------------------------------------ helpers */
const names = () => new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [u.id, u.name]));
function guard(user) { ensure(); if (!pp().mayUse(user)) fail(403, 'The Purchase / Stores panel is for the Purchase and Stores team'); }
function guardEdit(user) { guard(user); if (!pp().mayEdit(user)) fail(403, 'You can view purchasing but not change it'); }
function page(rows, q = {}) {
  const size = Math.min(Math.max(Number(q.size) || 15, 5), 100);
  const total = rows.length; const pages = Math.max(1, Math.ceil(total / size));
  const p = Math.min(Math.max(Number(q.page) || 1, 1), pages);
  return { total, page: p, size, rows: rows.slice((p - 1) * size, p * size) };
}
function range(q = {}) {
  const from = dateMs(q.from); const to = dateMs(q.to);
  return { from: Number.isFinite(from) ? from : null, to: Number.isFinite(to) ? to + DAY - 1 : null };
}
const inR = (r, at) => (!r.from || num(at) >= r.from) && (!r.to || num(at) <= r.to);
const search = (q, ...vals) => { const s = lc(txt(q.search, 80)); return !s || vals.some((v) => lc(v).includes(s)); };
function amcFor(orderId, machineId) {
  try {
    let oid = orderId;
    if (!oid && machineId) oid = (db.prepare('SELECT order_id FROM machines WHERE id = ?').get(machineId) || {}).order_id;
    if (!oid) return null;
    return db.prepare("SELECT id FROM amc WHERE order_id = ? AND status = 'active' AND (expiry_date IS NULL OR expiry_date >= ?) ORDER BY expiry_date DESC").get(oid, Date.now()) || null;
  } catch (_) { return null; }
}
function partMap() { return new Map(db.prepare('SELECT id, name, sku, unit, stock_qty, reorder_level, min_level, max_level, category, location, machine_compat, item_kind, vendor_id, created_at FROM spare_parts').all().map((p) => [p.id, p])); }

function reservedAll() { return inv().reservedMap(); } // material requests approved + spare requests approved, not issued
function inTransitMap() {
  try { return new Map(db.prepare("SELECT part_id, SUM(qty) AS q FROM stock_transfers WHERE status = 'in_transit' GROUP BY part_id").all().map((r) => [r.part_id, num(r.q)])); } catch (_) { return new Map(); }
}
function onOrderMap() {
  return new Map(db.prepare(`SELECT part_id, SUM(qty - accepted_qty) AS q FROM purchase_order_lines pl JOIN purchase_orders p ON p.id = pl.po_id
    WHERE p.status IN ('approved','sent','partly_received') AND part_id IS NOT NULL GROUP BY part_id`).all().map((r) => [r.part_id, num(r.q)]));
}
function stockStatus(p, available) {
  if (num(p.stock_qty) <= 0) return { key: 'out', label: 'Out of stock' };
  if (num(p.reorder_level) > 0 && num(p.stock_qty) <= num(p.reorder_level)) return { key: 'low', label: num(p.min_level) > 0 && num(p.stock_qty) <= num(p.min_level) ? 'Below minimum' : 'Low stock' };
  if (available <= 0) return { key: 'reserved', label: 'All reserved' };
  return { key: 'ok', label: 'In stock' };
}
/** Stock figures of one part: stock, reserved, available (never below 0), in transit, on order, and the shortage for a quantity. */
function stockFigures(partId, qty, maps) {
  const pm = maps || {};
  const p = (pm.parts || partMap()).get(partId);
  if (!p) return null;
  const reserved = num((pm.reserved || reservedAll()).get(partId));
  const available = Math.max(num(p.stock_qty) - reserved, 0);
  const out = { part_id: p.id, code: p.sku || p.id, name: p.name, unit: p.unit, stock: num(p.stock_qty), reserved, available, in_transit: num((pm.transit || inTransitMap()).get(partId)), on_order: num((pm.onOrder || onOrderMap()).get(partId)), reorder_level: num(p.reorder_level), status: stockStatus(p, available) };
  if (qty != null) out.shortage = Math.max(num(qty) - available, 0);
  return out;
}

/* ------------------------------------------------------------------ labels */
const PR_STATUS = { draft: 'Draft', submitted: 'Pending approval', approved: 'Approved', rejected: 'Rejected', ordered: 'Converted to PO', cancelled: 'Cancelled', part_fulfilled: 'Partially fulfilled', fulfilled: 'Fulfilled' };
const PO_STATUS = { draft: 'Draft', submitted: 'Pending approval', approved: 'Approved', sent: 'Issued to supplier', partly_received: 'Partially received', received: 'Fully received', rejected: 'Rejected', cancelled: 'Cancelled' };
const DEPT = { production: 'Production', service: 'Service', reorder: 'Stores (low stock)', manual: 'Other' };
const PR_TABS = { all: 'All requests', draft: 'Draft', submitted: 'Pending approval', approved: 'Approved', ordered: 'Converted to PO', rejected: 'Rejected / cancelled' };
const PO_TABS = { all: 'All POs', open: 'Open', submitted: 'Pending approval', approved: 'Approved', sent: 'Issued', partly_received: 'Partially received', received: 'Fully received', cancelled: 'Cancelled / rejected' };
const GRN_TABS = { all: 'All GRNs', today: 'Today', month: 'This month', full: 'Fully received', partial: 'Partially received', inspection: 'Waiting for inspection', issues: 'Short / damaged / excess' };
const STOCK_TABS = { all: 'All stock', low: 'Low stock', out: 'Out of stock', reserved: 'Reserved stock' };
const ISSUE_TABS = { all: 'All', production: 'Production', service: 'Service', amc: 'AMC', dealer: 'Dealer', transfer: 'Store transfer', returns: 'Returns' };

/* ------------------------------------------------------------------ purchase requests */
function prStatusOf(r, po) {
  if (r.status === 'ordered' && po) { if (po.status === 'received') return 'fulfilled'; if (po.status === 'partly_received') return 'part_fulfilled'; }
  return r.status;
}
function prBase(user) {
  const nm = names(); const price = pp().mayPrice(user);
  const parts = partMap(); const reserved = reservedAll(); const transit = inTransitMap(); const onOrder = onOrderMap(); const maps = { parts, reserved, transit, onOrder };
  const lines = new Map();
  for (const l of db.prepare('SELECT * FROM purchase_request_lines ORDER BY id').all()) { if (!lines.has(l.pr_id)) lines.set(l.pr_id, []); lines.get(l.pr_id).push(l); }
  const pos = new Map(db.prepare("SELECT id, pr_id, status FROM purchase_orders WHERE status != 'cancelled' ORDER BY created_at").all().map((p) => [p.pr_id, p]));
  let mrDept = new Map(); try { mrDept = new Map(db.prepare('SELECT id, department, priority FROM material_requests').all().map((m) => [m.id, m])); } catch (_) { /* none */ }
  return db.prepare('SELECT * FROM purchase_requests ORDER BY requested_at DESC').all().map((r) => {
    const ls = (lines.get(r.id) || []).map((l) => {
      const f = l.part_id ? stockFigures(l.part_id, l.qty, maps) : null;
      const o = { id: l.id, part_id: l.part_id, code: l.item_code || (f && f.code) || '', description: l.description, qty: num(l.qty), unit: l.unit || (f && f.unit) || '', available: f ? f.available : null, shortage: f ? f.shortage : null, material_id: l.material_id, spare_request_id: l.spare_request_id, notes: l.notes };
      if (price) o.est_price = l.est_price;
      return o;
    });
    const po = pos.get(r.id) || null; const mr = r.mr_id ? mrDept.get(r.mr_id) : null;
    const status = prStatusOf(r, po);
    const value = price ? Math.round(ls.reduce((s, l) => s + (l.est_price ? num(l.est_price) * l.qty : 0), 0) * 100) / 100 : undefined;
    return {
      id: r.id, status, status_label: PR_STATUS[status] || status, raw_status: r.status, source: r.source, department: mr && mr.department ? mr.department : (DEPT[r.source] || r.source),
      priority: r.priority || (mr && mr.priority) || 'normal', requested_at: r.requested_at, requested_by: nm.get(r.requested_by) || null, requested_by_id: r.requested_by,
      needed_by: r.needed_by, reason: r.reason, order_id: r.order_id, mr_id: r.mr_id, decided_by: nm.get(r.decided_by) || null, decided_at: r.decided_at, decision_note: r.decision_note,
      lines: ls, item: ls.length ? `${ls[0].description}${ls.length > 1 ? ` +${ls.length - 1} more` : ''}` : '', qty: ls.reduce((s, l) => s + l.qty, 0),
      shortage: ls.reduce((s, l) => s + num(l.shortage), 0), po: po ? { id: po.id, status: po.status, status_label: PO_STATUS[po.status] || po.status } : null, value,
      linked: r.mr_id || r.order_id || (ls.find((l) => l.spare_request_id) || {}).spare_request_id || null,
      can_decide: r.status === 'submitted' && pp().mayApprove(user) && (Number(r.requested_by) !== Number(user.id) || sp().selfOk(user)),
      can_edit: pp().mayEdit(user),
    };
  });
}
function prTabOf(r) { return r.raw_status === 'cancelled' || r.raw_status === 'rejected' ? 'rejected' : r.raw_status; }
function prList(user, q = {}) {
  guard(user);
  const rg = range(q);
  let rows = prBase(user).filter((r) => inR(rg, r.requested_at) && (!q.department || lc(r.department) === lc(q.department) || r.source === q.department)
    && (!q.priority || r.priority === q.priority) && (!q.status || r.status === q.status) && search(q, r.id, r.item, r.requested_by, r.linked, r.department));
  const counts = Object.fromEntries(Object.keys(PR_TABS).map((k) => [k, k === 'all' ? rows.length : rows.filter((r) => prTabOf(r) === k).length]));
  const tab = PR_TABS[q.tab] ? q.tab : 'all';
  if (tab !== 'all') rows = rows.filter((r) => prTabOf(r) === tab);
  return { tabs: PR_TABS, tab, counts, ...page(rows, q), departments: [...new Set(prBase(user).map((r) => r.department))], statuses: PR_STATUS, can_create: pp().mayEdit(user), can_see_prices: pp().mayPrice(user) };
}
function historyOf(type, id) {
  const nm = names();
  try {
    return db.prepare('SELECT action, details, actor_id AS user_id, created_at FROM audit_logs WHERE entity_type = ? AND entity_id = ? ORDER BY created_at DESC, id DESC LIMIT 60').all(type, String(id))
      .map((a) => ({ action: a.action.replace(/_/g, ' '), by: nm.get(a.user_id) || 'System', at: a.created_at, details: (() => { try { return JSON.parse(a.details || '{}'); } catch (_) { return {}; } })() }));
  } catch (_) { return []; }
}
function prDetail(user, id) {
  guard(user);
  const r = prBase(user).find((x) => x.id === String(id || ''));
  if (!r) fail(404, 'Purchase request not found');
  return { ...r, history: historyOf('purchase_request', r.id), documents: sp().docsOf('pr', r.id) };
}
/** Stock check for a planned request: availability, shortage, and an open request already covering this item. */
function stockCheck(user, q = {}) {
  guard(user);
  const partId = txt(q.part_id, 40); const qty = Number(q.qty) || 0;
  const f = stockFigures(partId, qty);
  if (!f) fail(404, 'Item not found');
  const open = db.prepare(`SELECT p.id, p.status, l.qty FROM purchase_request_lines l JOIN purchase_requests p ON p.id = l.pr_id
    WHERE l.part_id = ? AND p.status IN ('draft','submitted','approved','ordered') ORDER BY p.requested_at DESC`).all(partId)
    .filter((x) => { if (x.status !== 'ordered') return true; const po = db.prepare("SELECT status FROM purchase_orders WHERE pr_id = ? AND status != 'cancelled'").get(x.id); return !po || !['received'].includes(po.status); });
  return { ...f, open_requests: open, purchase_needed: f.shortage > 0, suggestion: f.shortage > 0 ? `Purchase only the shortage: ${f.shortage} ${f.unit || ''}`.trim() : 'Enough stock is available: reserve or issue from stock, no purchase needed' };
}
/**
 * New purchase request from the panel. Uses the existing createPr (same validation, numbering, notices); adds the
 * priority, the duplicate check for the same open requirement and (for stock items) "shortage only" by default.
 */
function createPr(user, body = {}) {
  guardEdit(user);
  const lines = Array.isArray(body.lines) ? body.lines : [];
  const dupes = [];
  for (const l of lines) {
    if (l.spare_request_id) {
      const on = db.prepare(`SELECT p.id FROM purchase_request_lines l JOIN purchase_requests p ON p.id = l.pr_id WHERE l.spare_request_id = ? AND p.status NOT IN ('rejected','cancelled')`).get(String(l.spare_request_id));
      if (on) dupes.push(`spare request ${l.spare_request_id} is already on ${on.id}`);
    }
    if (l.part_id && !(body.confirm_duplicate === true || body.confirm_duplicate === 'true')) {
      const open = stockCheck(user, { part_id: l.part_id, qty: l.qty }).open_requests.filter((x) => x.status !== 'ordered');
      if (open.length) dupes.push(`${l.description || l.part_id} is already on open request ${open.map((x) => x.id).join(', ')}`);
    }
  }
  if (dupes.length) fail(409, `Possible duplicate: ${dupes.join('; ')}. Add to the existing request instead, or confirm this is a separate need.`, { code: 'PR_DUPLICATE' });
  if (body.confirm_duplicate === true || body.confirm_duplicate === 'true') { if (txt(body.duplicate_reason, 300).length < 5) fail(400, 'Say why a second request is needed (at least 5 characters)'); }
  const priority = ['low', 'normal', 'high', 'urgent'].includes(body.priority) ? body.priority : 'normal';
  const out = pp().createPr(user, { ...body, lines });
  db.prepare('UPDATE purchase_requests SET priority = ? WHERE id = ?').run(priority, out.id);
  if (body.confirm_duplicate === true || body.confirm_duplicate === 'true') audit(user, 'purchase_request_duplicate_confirmed', 'purchase_request', out.id, { reason: txt(body.duplicate_reason, 300) });
  return prDetail(user, out.id);
}

/* ------------------------------------------------------------------ purchase orders */
function poBase(user) {
  const nm = names(); const price = pp().mayPrice(user); const now = Date.now();
  const lines = new Map();
  for (const l of db.prepare('SELECT * FROM purchase_order_lines ORDER BY id').all()) { if (!lines.has(l.po_id)) lines.set(l.po_id, []); lines.get(l.po_id).push(l); }
  const grns = new Map();
  for (const g of db.prepare('SELECT id, po_id, received_at, inspection_status FROM goods_receipts ORDER BY received_at').all()) { if (!grns.has(g.po_id)) grns.set(g.po_id, []); grns.get(g.po_id).push(g); }
  return db.prepare('SELECT p.*, v.name AS vendor_name FROM purchase_orders p LEFT JOIN vendors v ON v.id = p.vendor_id ORDER BY p.created_at DESC').all().map((p) => {
    const ls = (lines.get(p.id) || []).map((l) => {
      const o = { id: l.id, part_id: l.part_id, code: l.item_code || '', description: l.description, unit: l.unit || '', qty: num(l.qty), received: num(l.received_qty), accepted: num(l.accepted_qty), pending: Math.max(0, num(l.qty) - num(l.accepted_qty)) };
      if (price) { o.unit_price = l.unit_price; o.tax_pct = l.tax_pct; o.amount = l.unit_price != null ? Math.round(num(l.unit_price) * num(l.qty) * 100) / 100 : null; o.tax = l.unit_price != null ? Math.round(num(l.unit_price) * num(l.qty) * num(l.tax_pct) / 100 * 100) / 100 : null; }
      return o;
    });
    const open = ['approved', 'sent', 'partly_received'].includes(p.status);
    const late = ['sent', 'partly_received'].includes(p.status) && p.expected_date && p.expected_date < now;
    const out = {
      id: p.id, pr_id: p.pr_id, vendor_id: p.vendor_id, vendor: p.vendor_name || p.vendor_id, status: p.status, status_label: PO_STATUS[p.status] || p.status, created_at: p.created_at, created_by: nm.get(p.created_by) || null, created_by_id: p.created_by,
      expected_date: p.expected_date, sent_at: p.sent_at, decided_by: nm.get(p.decided_by) || null, decided_at: p.decided_at, decision_note: p.decision_note, terms: p.terms, notes: p.notes, revision: num(p.revision),
      lines: ls, ordered: ls.reduce((s, l) => s + l.qty, 0), received: ls.reduce((s, l) => s + l.received, 0), accepted: ls.reduce((s, l) => s + l.accepted, 0), pending: ls.reduce((s, l) => s + l.pending, 0),
      grns: (grns.get(p.id) || []).map((g) => g.id), open, late: !!late, delivery: p.status === 'received' ? 'Delivered' : late ? 'Overdue' : p.status === 'partly_received' ? 'Part delivered' : p.status === 'sent' ? 'Awaiting delivery' : '—',
      can_decide: p.status === 'submitted' && pp().mayApprove(user) && (Number(p.created_by) !== Number(user.id) || sp().selfOk(user)),
    };
    if (price) {
      out.subtotal = Math.round(ls.reduce((s, l) => s + num(l.amount), 0) * 100) / 100;
      out.tax = Math.round(ls.reduce((s, l) => s + num(l.tax), 0) * 100) / 100;
      out.total = Math.round((out.subtotal + out.tax) * 100) / 100;
      out.received_value = Math.round(ls.reduce((s, l) => s + (l.unit_price != null ? num(l.unit_price) * l.accepted * (1 + num(l.tax_pct) / 100) : 0), 0) * 100) / 100;
    }
    if (sp().mayFin(user, 'V')) out.payment_terms = p.payment_terms;
    return out;
  });
}
function poTabOf(p, tab) {
  if (tab === 'open') return p.open || ['draft', 'submitted'].includes(p.status);
  if (tab === 'cancelled') return ['cancelled', 'rejected'].includes(p.status);
  return p.status === tab;
}
function poList(user, q = {}) {
  guard(user);
  const rg = range(q);
  let rows = poBase(user).filter((p) => inR(rg, p.created_at) && (!q.vendor || p.vendor_id === q.vendor) && (!q.status || p.status === q.status) && (!q.late || p.late)
    && search(q, p.id, p.vendor, p.pr_id, ...p.lines.map((l) => l.description)));
  const counts = Object.fromEntries(Object.keys(PO_TABS).map((k) => [k, k === 'all' ? rows.length : rows.filter((p) => poTabOf(p, k)).length]));
  const tab = PO_TABS[q.tab] ? q.tab : 'all';
  if (tab !== 'all') rows = rows.filter((p) => poTabOf(p, tab));
  const all = poBase(user);
  return {
    tabs: PO_TABS, tab, counts, ...page(rows, q), statuses: PO_STATUS, can_create: pp().mayEdit(user), can_see_prices: pp().mayPrice(user),
    vendors: db.prepare('SELECT id, name, status FROM vendors ORDER BY name').all(),
    approved_prs: prBase(user).filter((r) => r.raw_status === 'approved' && !r.po).map((r) => ({ id: r.id, item: r.item, department: r.department, lines: r.lines })),
    summary: { total: all.length, approved: all.filter((p) => ['approved', 'sent'].includes(p.status)).length, partly: all.filter((p) => p.status === 'partly_received').length, received: all.filter((p) => p.status === 'received').length, open: all.filter((p) => p.open).length, late: all.filter((p) => p.late).length },
  };
}
function poDetail(user, id) {
  guard(user);
  const p = poBase(user).find((x) => x.id === String(id || ''));
  if (!p) fail(404, 'Purchase order not found');
  const nm = names();
  const amendments = db.prepare('SELECT * FROM purchase_order_amendments WHERE po_id = ? ORDER BY id DESC').all(p.id).map((a) => ({ revision: a.revision, reason: a.reason, by: nm.get(a.amended_by) || null, at: a.amended_at, before: JSON.parse(a.before_json), after: JSON.parse(a.after_json) }));
  const price = pp().mayPrice(user);
  if (!price) amendments.forEach((a) => { for (const s of [a.before, a.after]) (s.lines || []).forEach((l) => { delete l.unit_price; delete l.tax_pct; }); });
  let bill = null;
  if (sp().mayFin(user, 'V')) bill = db.prepare('SELECT id, bill_no, bill_date, bill_amount FROM goods_receipts WHERE po_id = ? AND bill_no IS NOT NULL').all(p.id);
  return { ...p, history: historyOf('purchase_order', p.id), amendments, documents: sp().docsOf('po', p.id), bills: bill, can_amend: pp().mayEdit(user) && ['approved', 'sent'].includes(p.status) && !p.grns.length };
}
/**
 * Amendment of an approved / issued PO with no goods received yet: new expected date, terms, quantities (not above the
 * request) and supplier prices / tax (price right). The PO goes back for approval; old and new terms are kept.
 */
function amendPo(user, id, body = {}) {
  guardEdit(user);
  const p = db.prepare('SELECT * FROM purchase_orders WHERE id = ?').get(String(id || ''));
  if (!p) fail(404, 'Purchase order not found');
  if (!['approved', 'sent'].includes(p.status)) fail(409, p.status === 'draft' || p.status === 'submitted' ? 'This purchase order is not approved yet: change it before approval' : `A ${p.status} purchase order cannot be amended`);
  if (db.prepare('SELECT 1 FROM goods_receipts WHERE po_id = ?').get(p.id)) fail(409, 'Goods have been received against this purchase order: record a discrepancy or a return instead');
  const reason = txt(body.reason, 500);
  if (reason.length < 5) fail(400, 'Give the reason for the amendment (at least 5 characters)');
  const price = pp().mayPrice(user);
  const lines = db.prepare('SELECT pl.*, prl.qty AS pr_qty FROM purchase_order_lines pl LEFT JOIN purchase_request_lines prl ON prl.id = pl.pr_line_id WHERE pl.po_id = ? ORDER BY pl.id').all(p.id);
  const given = new Map((Array.isArray(body.lines) ? body.lines : []).map((l) => [Number(l.id), l]));
  const snap = (po, ls) => ({ expected_date: po.expected_date, terms: po.terms, lines: ls.map((l) => ({ id: l.id, description: l.description, qty: num(l.qty), unit_price: l.unit_price, tax_pct: l.tax_pct })) });
  const before = snap(p, lines);
  const nextLines = lines.map((l) => {
    const g = given.get(l.id) || {}; const o = { ...l };
    if (g.qty !== undefined && g.qty !== '') { const q = Number(g.qty); if (!Number.isFinite(q) || q <= 0) fail(400, `${l.description}: quantity must be above zero`); if (l.pr_qty != null && q > num(l.pr_qty)) fail(400, `${l.description}: not more than requested (${l.pr_qty})`); o.qty = q; }
    if (g.unit_price !== undefined && g.unit_price !== '') { if (!price) fail(403, 'Supplier prices need the purchase price right'); const v = Number(g.unit_price); if (!Number.isFinite(v) || v < 0) fail(400, `${l.description}: price must be a positive number`); o.unit_price = v; }
    if (g.tax_pct !== undefined && g.tax_pct !== '') { if (!price) fail(403, 'Tax needs the purchase price right'); const v = Number(g.tax_pct); if (!Number.isFinite(v) || v < 0 || v > 100) fail(400, `${l.description}: tax must be 0 to 100 %`); o.tax_pct = v; }
    return o;
  });
  const exp = body.expected_date !== undefined && body.expected_date !== '' ? dateMs(body.expected_date) : p.expected_date;
  if (Number.isNaN(exp)) fail(400, 'Expected delivery date is not valid');
  const terms = body.terms !== undefined ? (txt(body.terms, 1000) || null) : p.terms;
  const after = snap({ expected_date: exp, terms }, nextLines);
  if (JSON.stringify(before) === JSON.stringify(after)) fail(400, 'Nothing was changed');
  const now = Date.now(); const rev = num(p.revision) + 1;
  db.transaction(() => {
    for (const l of nextLines) db.prepare('UPDATE purchase_order_lines SET qty = ?, unit_price = ?, tax_pct = ? WHERE id = ?').run(l.qty, l.unit_price, l.tax_pct, l.id);
    db.prepare("UPDATE purchase_orders SET expected_date = ?, terms = ?, status = 'submitted', submitted_at = ?, decided_by = NULL, decided_at = NULL, decision_note = NULL, revision = ?, updated_at = ? WHERE id = ?").run(exp, terms, now, rev, now, p.id);
    db.prepare('INSERT INTO purchase_order_amendments (po_id, revision, reason, before_json, after_json, amended_by, amended_at) VALUES (?,?,?,?,?,?,?)').run(p.id, rev, reason, JSON.stringify(before), JSON.stringify(after), user.id, now);
  })();
  audit(user, 'purchase_order_amended', 'purchase_order', p.id, { revision: rev, reason, before, after, previous_status: p.status });
  const notifyIds = db.prepare("SELECT id FROM users WHERE is_active = 1 AND (tier IN ('purchase_stores','super_admin') OR role = 'admin')").all().map((u) => u.id).filter((x) => Number(x) !== Number(user.id));
  ring(notifyIds.filter((uid) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(uid); return u && pp().mayApprove(u); }), `po:${p.id}:amend:${rev}`, `Purchase order ${p.id} amended: approve again`, `Revision ${rev}: ${reason}`);
  return poDetail(user, p.id);
}

/* ------------------------------------------------------------------ goods receipts */
function grnBase(user) {
  const nm = names(); const price = pp().mayPrice(user);
  const lines = new Map();
  for (const l of db.prepare(`SELECT gl.*, pl.description, pl.item_code, pl.unit, pl.qty AS ordered, pl.unit_price, pl.tax_pct, pl.part_id FROM goods_receipt_lines gl JOIN purchase_order_lines pl ON pl.id = gl.po_line_id ORDER BY gl.id`).all()) { if (!lines.has(l.grn_id)) lines.set(l.grn_id, []); lines.get(l.grn_id).push(l); }
  const disc = new Map();
  for (const d of db.prepare('SELECT id, grn_id, kind, qty, status, resolution FROM grn_discrepancies').all()) { if (!disc.has(d.grn_id)) disc.set(d.grn_id, []); disc.get(d.grn_id).push(d); }
  const pos = new Map(db.prepare('SELECT p.id, p.status, p.vendor_id, v.name AS vendor_name, p.pr_id FROM purchase_orders p LEFT JOIN vendors v ON v.id = p.vendor_id').all().map((p) => [p.id, p]));
  return db.prepare('SELECT * FROM goods_receipts ORDER BY received_at DESC').all().map((g) => {
    const po = pos.get(g.po_id) || {};
    const ls = (lines.get(g.id) || []).map((l) => { const o = { id: l.id, code: l.item_code || '', description: l.description, unit: l.unit || '', ordered: num(l.ordered), received: num(l.received), accepted: num(l.accepted), rejected: num(l.rejected), damaged: num(l.damaged), invoiced: l.invoiced, batch: l.batch, serial: l.serial, location: l.location, status: l.status, remarks: l.remarks }; if (price) { o.unit_price = l.unit_price; o.amount = l.unit_price != null ? Math.round(num(l.unit_price) * num(l.accepted) * 100) / 100 : null; } return o; });
    const ds = disc.get(g.id) || [];
    const pending = g.inspection_status === 'pending';
    const kind = pending ? 'inspection' : (po.status === 'received' ? 'full' : 'partial');
    const out = {
      id: g.id, po_id: g.po_id, pr_id: po.pr_id || null, vendor: po.vendor_name || g.vendor_id || '', received_at: g.received_at, received_by: nm.get(g.received_by) || null, reference: g.reference && !String(g.reference).startsWith('key:') ? g.reference : null, notes: g.notes,
      inspection: pending ? 'Waiting for inspection' : 'Inspected', inspected_by: nm.get(g.inspected_by) || null, inspected_at: g.inspected_at, lines: ls,
      received: ls.reduce((s, l) => s + l.received, 0), accepted: ls.reduce((s, l) => s + l.accepted, 0), rejected: ls.reduce((s, l) => s + l.rejected + l.damaged, 0),
      discrepancies: ds.map((d) => ({ id: d.id, kind: d.kind, qty: num(d.qty), status: d.status, resolution: d.resolution })), has_issue: ds.length > 0, kind,
      status_label: pending ? 'Waiting for inspection' : ds.length ? 'Received with discrepancies' : kind === 'full' ? 'Fully received' : 'Partially received',
    };
    if (price) out.value = Math.round(ls.reduce((s, l) => s + num(l.amount), 0) * 100) / 100;
    if (sp().mayFin(user, 'V')) { out.bill_no = g.bill_no; out.bill_date = g.bill_date; out.bill_amount = g.bill_amount; }
    return out;
  });
}
function grnTab(g, tab) {
  if (tab === 'today') return istDay(g.received_at) === istDay(Date.now());
  if (tab === 'month') return istDay(g.received_at).slice(0, 7) === istDay(Date.now()).slice(0, 7);
  if (tab === 'issues') return g.has_issue;
  return g.kind === tab;
}
function grnList(user, q = {}) {
  guard(user);
  const rg = range(q);
  let rows = grnBase(user).filter((g) => inR(rg, g.received_at) && (!q.po || g.po_id === q.po) && (!q.vendor || lc(g.vendor) === lc(q.vendor)) && search(q, g.id, g.po_id, g.vendor, g.reference, ...g.lines.map((l) => l.description)));
  const counts = Object.fromEntries(Object.keys(GRN_TABS).map((k) => [k, k === 'all' ? rows.length : rows.filter((g) => grnTab(g, k)).length]));
  const tab = GRN_TABS[q.tab] ? q.tab : 'all';
  if (tab !== 'all') rows = rows.filter((g) => grnTab(g, tab));
  const awaiting = poBase(user).filter((p) => ['sent', 'partly_received'].includes(p.status)).map((p) => ({ id: p.id, vendor: p.vendor, expected_date: p.expected_date, pending: p.pending, late: p.late, lines: p.lines }));
  return { tabs: GRN_TABS, tab, counts, ...page(rows, q), awaiting, locations: sp().rules().locations, inspection_required: rules().inspection_required, excess_pct: rules().excess_receipt_pct, can_receive: pp().mayEdit(user) };
}
function grnDetail(user, id) {
  guard(user);
  const g = grnBase(user).find((x) => x.id === String(id || ''));
  if (!g) fail(404, 'Goods receipt not found');
  const movements = db.prepare("SELECT part_id, qty, balance_after, location, created_at FROM stock_movements WHERE ref_type = 'grn' AND ref_id = ? ORDER BY id").all(g.id);
  return { ...g, movements, history: historyOf('purchase_order', g.po_id).filter((h) => (h.details && (h.details.grn === g.id)) || /received|inspected/.test(h.action)), documents: sp().docsOf('grn', g.id) };
}
/**
 * Goods receipt from the panel: the existing receive() (stock only for accepted quantities; rejected / damaged become
 * discrepancies), plus the panel rules - inspection required, and excess receipts within the Super Admin tolerance
 * recorded as an "excess" discrepancy for review (never put into stock automatically).
 */
function receive(user, poId, body = {}) {
  guardEdit(user);
  const r = rules();
  const p = db.prepare('SELECT * FROM purchase_orders WHERE id = ?').get(String(poId || ''));
  if (!p) fail(404, 'Purchase order not found');
  const lines = new Map(db.prepare('SELECT * FROM purchase_order_lines WHERE po_id = ?').all(p.id).map((l) => [l.id, l]));
  const excess = [];
  const given = (Array.isArray(body.lines) ? body.lines : []).map((g) => {
    const l = lines.get(Number(g.po_line_id)); if (!l) return g;
    const received = Number(g.received) || 0;
    const pendingInsp = num(db.prepare("SELECT SUM(received) AS q FROM goods_receipt_lines WHERE po_line_id = ? AND status = 'pending_inspection'").get(l.id).q);
    const due = num(l.qty) - num(l.accepted_qty) - pendingInsp;
    if (received > due) {
      const allowed = Math.floor(num(l.qty) * num(r.excess_receipt_pct) / 100);
      if (received - due > allowed) fail(400, `${l.description}: received ${received} is more than the ${due} still due${allowed ? ` (excess allowed up to ${allowed})` : ''}. Refuse the extra or ask the Super Admin to set an excess tolerance.`);
      excess.push({ l, qty: received - due });
      const out = { ...g, received: due };
      if (g.accepted !== undefined && g.accepted !== '') out.accepted = Math.min(Number(g.accepted), due);
      if (g.damaged !== undefined && g.damaged !== '') out.damaged = Math.min(Number(g.damaged), Math.max(due - (out.accepted != null ? Number(out.accepted) : 0), 0));
      return out;
    }
    return g;
  });
  const key = txt(body.client_key, 80);
  if (key) { const dup = db.prepare('SELECT id FROM goods_receipts WHERE po_id = ? AND client_key = ?').get(p.id, key); if (dup) return { ...grnDetail(user, dup.id), duplicate: true }; }
  const res = pp().receive(user, p.id, { ...body, lines: given, inspect_later: body.inspect_later === true || body.inspect_later === 'true' || r.inspection_required });
  if (res.duplicate) return res;
  const grn = res.grn_id; const now = Date.now();
  if (key) db.prepare('UPDATE goods_receipts SET client_key = ? WHERE id = ?').run(key, grn);
  if (excess.length) {
    for (const x of excess) db.prepare("INSERT INTO grn_discrepancies (grn_id, po_id, po_line_id, part_id, description, kind, qty, remarks, created_by, created_at) VALUES (?,?,?,?,?,'excess',?,?,?,?)")
      .run(grn, p.id, x.l.id, x.l.part_id || null, x.l.description, x.qty, 'Delivered above the ordered quantity: keep (with approval) or return to the supplier', user.id, now);
    audit(user, 'goods_received_excess', 'purchase_order', p.id, { grn, lines: excess.map((x) => ({ line: x.l.id, qty: x.qty })) });
    ring(approversOf(user.id), `grnex:${grn}`, `Excess delivery on ${grn}`, excess.map((x) => `${x.l.description}: ${x.qty} above the order`).join('; '));
  }
  // Accounts: the receipt documents are ready for invoice verification (once the goods are inspected / in stock).
  const g = db.prepare('SELECT inspection_status FROM goods_receipts WHERE id = ?').get(grn);
  if (g && g.inspection_status !== 'pending') ring(accountsIds(), `grnacc:${grn}`, `Goods receipt ${grn} ready for invoice check`, `${p.id}: match the supplier invoice with the accepted quantities.`);
  return grnDetail(user, grn);
}
/**
 * Excess delivered above the order: kept only by an approver (not the person who received it), then it enters stock as a
 * GRN movement; otherwise it goes back to the supplier. Recorded on the discrepancy and audited either way.
 */
function resolveExcess(user, id, body = {}) {
  guardEdit(user);
  const d = db.prepare("SELECT * FROM grn_discrepancies WHERE id = ? AND kind = 'excess'").get(Number(id));
  if (!d) fail(404, 'Excess delivery not found');
  if (d.status !== 'open') fail(409, 'This excess delivery is already decided');
  const note = txt(body.note, 500); if (note.length < 5) fail(400, 'Add a note (at least 5 characters)');
  if (body.action === 'keep') {
    if (!pp().mayApprove(user)) fail(403, 'Keeping goods above the order needs an approver');
    if (Number(d.created_by) === Number(user.id) && !sp().selfOk(user)) fail(403, 'Someone other than the person who received the goods decides');
    let partId = d.part_id;
    if (!partId) fail(409, 'Link the PO line to a stock item first');
    db.transaction(() => {
      const upd = db.prepare("UPDATE grn_discrepancies SET status = 'resolved', resolution = 'kept', resolution_note = ?, resolved_by = ?, resolved_at = ? WHERE id = ? AND status = 'open'").run(note, user.id, Date.now(), d.id);
      if (upd.changes !== 1) fail(409, 'This excess delivery is already decided');
      inv().postMovement(user, partId, num(d.qty), 'grn', { refType: 'grn', refId: d.grn_id, notes: `Excess kept: ${note}` });
    }).immediate();
    audit(user, 'grn_excess_kept', 'goods_receipt', d.grn_id, { discrepancy_id: d.id, qty: d.qty, note });
  } else if (body.action === 'return') {
    sp().resolveDiscrepancy(user, d.id, { resolution: 'return_to_vendor', note });
  } else fail(400, 'Choose keep or return');
  return grnDetail(user, d.grn_id);
}
function inspect(user, grnId, body = {}) {
  guardEdit(user);
  const out = pp().inspectGrn(user, grnId, body);
  ring(accountsIds(), `grnacc:${out.grn_id}`, `Goods receipt ${out.grn_id} ready for invoice check`, `${out.id}: inspected; match the supplier invoice with the accepted quantities.`);
  return grnDetail(user, out.grn_id);
}

/* ------------------------------------------------------------------ inventory */
function stockRows(user, q = {}) {
  const parts = [...partMap().values()]; const reserved = reservedAll(); const transit = inTransitMap(); const onOrder = onOrderMap();
  const lastMove = new Map(db.prepare('SELECT part_id, MAX(created_at) AS at FROM stock_movements GROUP BY part_id').all().map((r) => [r.part_id, r.at]));
  const sums = new Map(db.prepare(`SELECT part_id, SUM(CASE WHEN qty > 0 AND type IN ('grn','return','transfer_in') THEN qty ELSE 0 END) AS rin,
      SUM(CASE WHEN qty < 0 AND type IN ('issue','spare_dispatch') THEN -qty ELSE 0 END) AS rout, SUM(CASE WHEN type = 'opening' THEN qty ELSE 0 END) AS opening FROM stock_movements GROUP BY part_id`).all().map((r) => [r.part_id, r]));
  return parts.map((p) => {
    const res = num(reserved.get(p.id)); const available = Math.max(num(p.stock_qty) - res, 0); const s = sums.get(p.id) || {};
    return { id: p.id, code: p.sku || p.id, name: p.name, category: p.category || '', kind: p.item_kind || 'both', unit: p.unit || '', location: p.location || sp().rules().locations[0], machine_compat: p.machine_compat || '',
      opening: num(s.opening), received: num(s.rin), issued: num(s.rout), stock: num(p.stock_qty), reserved: res, available, in_transit: num(transit.get(p.id)), on_order: num(onOrder.get(p.id)),
      min_level: num(p.min_level), reorder_level: num(p.reorder_level), max_level: num(p.max_level), status: stockStatus(p, available), last_movement: lastMove.get(p.id) || null };
  }).filter((p) => (!q.category || lc(p.category) === lc(q.category)) && (!q.location || lc(p.location) === lc(q.location)) && (!q.kind || p.kind === q.kind || p.kind === 'both')
    && (!q.stock_status || p.status.key === q.stock_status) && search(q, p.code, p.name, p.category, p.machine_compat))
    .sort((a, b) => a.name.localeCompare(b.name));
}
function stockTab(p, tab) { if (tab === 'low') return p.status.key === 'low'; if (tab === 'out') return p.status.key === 'out'; if (tab === 'reserved') return p.reserved > 0; return true; }
function stockList(user, q = {}) {
  guard(user);
  let rows = stockRows(user, q);
  const counts = Object.fromEntries(Object.keys(STOCK_TABS).map((k) => [k, rows.filter((p) => stockTab(p, k)).length]));
  const tab = STOCK_TABS[q.tab] ? q.tab : 'all';
  rows = rows.filter((p) => stockTab(p, tab));
  const all = stockRows(user, {});
  const r = range({ from: istDay(Date.now()).slice(0, 8) + '01', to: istDay(Date.now()) });
  const mv = db.prepare('SELECT type, COUNT(*) AS n FROM stock_movements WHERE created_at >= ? GROUP BY type').all(r.from);
  const mvCount = (types) => mv.filter((m) => types.includes(m.type)).reduce((s, m) => s + m.n, 0);
  return {
    tabs: STOCK_TABS, tab, counts, ...page(rows, q),
    summary: { total: all.length, in_stock: all.filter((p) => p.status.key === 'ok').length, low: all.filter((p) => p.status.key === 'low').length, reorder: all.filter((p) => p.reorder_level > 0 && p.stock <= p.reorder_level && p.on_order <= 0).length, out: all.filter((p) => p.status.key === 'out').length },
    month: { received: mvCount(['grn']), issued: mvCount(['issue', 'spare_dispatch']), transferred: mvCount(['transfer_out']), adjustments: mvCount(['adjustment', 'reconciliation']), returns: mvCount(['return']) },
    categories: [...new Set(all.map((p) => p.category).filter(Boolean))].sort(), locations: sp().rules().locations,
    can_edit: pp().mayEdit(user), can_approve: pp().mayApprove(user),
  };
}
const MV_LABEL = { opening: 'Opening stock', grn: 'Goods received', issue: 'Issued', return: 'Returned', adjustment: 'Adjustment', transfer_out: 'Transfer out', transfer_in: 'Transfer in', spare_dispatch: 'Spare dispatched', reconciliation: 'Stock count' };
function movementList(user, q = {}) {
  guard(user);
  const rg = range(q); const nm = names(); const parts = partMap();
  const rows = db.prepare('SELECT * FROM stock_movements ORDER BY created_at DESC, id DESC LIMIT 20000').all()
    .filter((m) => inR(rg, m.created_at) && (!q.type || m.type === q.type) && (!q.part_id || m.part_id === q.part_id) && (!q.location || lc(m.location) === lc(q.location)))
    .map((m) => { const p = parts.get(m.part_id) || {}; return { id: m.id, at: m.created_at, part_id: m.part_id, code: p.sku || m.part_id, name: p.name || m.part_id, unit: p.unit || '', type: m.type, type_label: MV_LABEL[m.type] || m.type, qty: num(m.qty), balance_after: num(m.balance_after), location: m.location, ref: m.ref_id ? `${m.ref_type || ''} ${m.ref_id}`.trim() : '', ref_type: m.ref_type, ref_id: m.ref_id, notes: m.notes, by: nm.get(m.created_by) || 'System' }; })
    .filter((m) => search(q, m.code, m.name, m.ref, m.notes));
  return { ...page(rows, q), types: MV_LABEL };
}
function itemDetail(user, partId) {
  guard(user);
  const row = stockRows(user, {}).find((p) => p.id === String(partId || ''));
  if (!row) fail(404, 'Item not found');
  return { ...row, locations: sp().locationBalances(row.id), movements: movementList(user, { part_id: row.id, size: 20 }).rows,
    requests: db.prepare("SELECT id, qty, status, created_at, service_complaint_id FROM spare_part_requests WHERE part_id = ? ORDER BY created_at DESC LIMIT 10").all(row.id) };
}

/* ------------------------------------------------------------------ transfers (in transit) */
function transferList(user, q = {}) {
  guard(user); const nm = names(); const parts = partMap();
  const rows = db.prepare('SELECT * FROM stock_transfers ORDER BY created_at DESC').all().map((t) => ({ id: t.id, part: (parts.get(t.part_id) || {}).name || t.part_id, part_id: t.part_id, qty: num(t.qty), from: t.from_location, to: t.to_location, status: t.status || 'completed', status_label: t.status === 'in_transit' ? 'In transit' : 'Received', notes: t.notes, by: nm.get(t.created_by) || null, at: t.created_at, received_by: nm.get(t.received_by) || null, received_at: t.received_at }))
    .filter((t) => (!q.status || t.status === q.status) && search(q, t.id, t.part, t.from, t.to));
  return { ...page(rows, q), in_transit: rows.filter((t) => t.status === 'in_transit').length };
}
/** Transfer between stores. With the in-transit rule the goods leave the source now and are received at the destination later. */
function transfer(user, body = {}) {
  guardEdit(user);
  if (!rules().transfer_in_transit || body.instant === true) return sp().transfer(user, body);
  const p = db.prepare('SELECT * FROM spare_parts WHERE id = ?').get(String(body.part_id || ''));
  if (!p) fail(404, 'Item not found');
  const qty = Number(body.qty); if (!Number.isSafeInteger(qty) || qty <= 0) fail(400, 'Quantity must be a whole number above zero');
  const locs = sp().rules().locations;
  const from = locs.find((l) => lc(l) === lc(body.from_location)); const to = locs.find((l) => lc(l) === lc(body.to_location));
  if (!from || !to) fail(400, 'Choose both stores from the store list');
  if (lc(from) === lc(to)) fail(400, 'Choose two different stores');
  const key = txt(body.client_key, 80) || null;
  if (key) { const dup = db.prepare('SELECT id FROM stock_transfers WHERE created_by = ? AND client_key = ?').get(user.id, key); if (dup) return { id: dup.id, duplicate: true }; }
  const id = db.nextSequentialId('stock_transfers', 'TRF-'); const now = Date.now(); const notes = txt(body.notes, 500) || null;
  db.transaction(() => {
    inv().postMovement(user, p.id, -qty, 'transfer_out', { refType: 'stock_transfer', refId: id, notes: `To ${to} (in transit)${notes ? `: ${notes}` : ''}`, location: from });
    db.prepare("INSERT INTO stock_transfers (id, part_id, qty, from_location, to_location, notes, created_by, created_at, client_key, status) VALUES (?,?,?,?,?,?,?,?,?,'in_transit')").run(id, p.id, qty, from, to, notes, user.id, now, key);
  }).immediate();
  audit(user, 'stock_transfer_sent', 'stock_transfer', id, { part_id: p.id, qty, from, to });
  ring(storesIds(user.id), `trf:${id}`, `Transfer ${id} to receive at ${to}`, `${p.name}: ${qty} ${p.unit || ''} from ${from}.`);
  return { id, status: 'in_transit' };
}
function receiveTransfer(user, id, body = {}) {
  guardEdit(user);
  const t = db.prepare('SELECT * FROM stock_transfers WHERE id = ?').get(String(id || ''));
  if (!t) fail(404, 'Transfer not found');
  if (t.status !== 'in_transit') fail(409, 'This transfer has already been received');
  const now = Date.now();
  db.transaction(() => {
    const upd = db.prepare("UPDATE stock_transfers SET status = 'completed', received_by = ?, received_at = ? WHERE id = ? AND status = 'in_transit'").run(user.id, now, t.id);
    if (upd.changes !== 1) fail(409, 'This transfer has already been received');
    inv().postMovement(user, t.part_id, num(t.qty), 'transfer_in', { refType: 'stock_transfer', refId: t.id, notes: `From ${t.from_location}${txt(body.notes, 300) ? `: ${txt(body.notes, 300)}` : ''}`, location: t.to_location });
  }).immediate();
  audit(user, 'stock_transfer_received', 'stock_transfer', t.id, { part_id: t.part_id, qty: t.qty, to: t.to_location });
  return { id: t.id, status: 'completed' };
}

/* ------------------------------------------------------------------ spare parts */
const DEALER_OPEN = ['submitted', 'under_review', 'stock_checked', 'quoted', 'approved'];
function spareRequestRows(user) {
  const nm = names(); const parts = partMap(); const reserved = reservedAll();
  const tickets = new Map(db.prepare('SELECT id, company, name, machine_serial_number, product, state FROM service_complaints').all().map((t) => [t.id, t]));
  const service = db.prepare('SELECT * FROM spare_part_requests ORDER BY created_at DESC').all().map((r) => {
    const p = parts.get(r.part_id) || {}; const t = tickets.get(r.service_complaint_id) || null;
    const avail = Math.max(num(p.stock_qty) - num(reserved.get(r.part_id)) + (r.status === 'approved' ? num(r.qty) : 0), 0);
    const amc = amcFor(r.order_id, r.machine_id);
    return { source: 'service', id: r.id, requested_by: nm.get(r.requested_by) || null, requested_at: r.created_at, customer: t ? (t.company || t.name) : (r.order_id || 'Internal'), ticket: r.service_complaint_id || null, machine: r.machine_id || (t && t.machine_serial_number) || null,
      reference: r.service_complaint_id || r.service_visit_id || r.order_id || null, amc: amc ? amc.id : null, part_id: r.part_id, part: p.name || r.part_id, code: p.sku || r.part_id, qty: num(r.qty), status: r.status,
      status_label: { pending: 'Waiting for approval', approved: 'Approved, to issue', dispatched: 'Issued', rejected: 'Rejected' }[r.status] || r.status, coverage: r.is_billable ? 'Chargeable' : 'Not charged (per service decision)', available: avail, shortage: Math.max(num(r.qty) - avail, 0), notes: r.notes };
  });
  let dealer = [];
  try {
    const dealers = new Map(db.prepare('SELECT id, name FROM dealers').all().map((d) => [d.id, d.name]));
    const bySku = new Map([...parts.values()].filter((p) => p.sku).map((p) => [lc(p.sku), p]));
    dealer = db.prepare("SELECT * FROM dealer_requests WHERE type = 'spare_parts' ORDER BY requested_at DESC").all().map((r) => {
      const p = r.part_number ? bySku.get(lc(r.part_number)) : null;
      const avail = p ? Math.max(num(p.stock_qty) - num(reserved.get(p.id)), 0) : null;
      return { source: 'dealer', id: r.id, requested_by: dealers.get(r.dealer_id) || r.dealer_id, requested_at: r.requested_at, customer: r.customer, ticket: r.related_ticket || null, machine: r.machine_serial || null, reference: r.related_ticket || null, amc: null,
        part_id: p ? p.id : null, part: r.part_name, code: r.part_number || '', qty: num(r.quantity), status: r.status || 'submitted', status_label: (require('./dealer-portal').SPARE_STATUS || {})[r.status || 'submitted'] || r.status, coverage: 'Per dealer agreement (Sales / Service decide)',
        urgency: r.urgency, available: avail, shortage: avail == null ? null : Math.max(num(r.quantity) - avail, 0), notes: r.details };
    });
  } catch (_) { dealer = []; }
  return [...service, ...dealer].sort((a, b) => num(b.requested_at) - num(a.requested_at));
}
const SPARE_TABS = { all: 'All spare parts', in: 'In stock', low: 'Low stock', out: 'Out of stock', fast: 'Fast moving', slow: 'Slow moving' };
function sparesList(user, q = {}) {
  guard(user);
  const since = Date.now() - 90 * DAY;
  const used = new Map(db.prepare("SELECT part_id, SUM(-qty) AS q FROM stock_movements WHERE qty < 0 AND type IN ('issue','spare_dispatch') AND created_at >= ? GROUP BY part_id").all(since).map((r) => [r.part_id, num(r.q)]));
  const usedVals = [...used.values()].sort((a, b) => b - a); const fastCut = usedVals.length ? usedVals[Math.min(Math.floor(usedVals.length * 0.2), usedVals.length - 1)] : Infinity;
  let rows = stockRows(user, { ...q, kind: 'spare' }).map((p) => ({ ...p, used_90d: used.get(p.id) || 0 }));
  const tabOf = (p, k) => ({ in: p.status.key === 'ok', low: p.status.key === 'low', out: p.status.key === 'out', fast: p.used_90d > 0 && p.used_90d >= fastCut, slow: p.used_90d === 0 && p.stock > 0 }[k] ?? true);
  const counts = Object.fromEntries(Object.keys(SPARE_TABS).map((k) => [k, rows.filter((p) => tabOf(p, k)).length]));
  const tab = SPARE_TABS[q.tab] ? q.tab : 'all';
  rows = rows.filter((p) => tabOf(p, tab));
  const reqs = spareRequestRows(user);
  return { tabs: SPARE_TABS, tab, counts, ...page(rows, q),
    summary: { total: counts.all, in_stock: counts.in, low: counts.low, pending: reqs.filter((r) => ['pending', 'approved', ...DEALER_OPEN].includes(r.status)).length, issued_month: db.prepare("SELECT COUNT(*) AS n FROM stock_movements WHERE type IN ('issue','spare_dispatch') AND created_at >= ?").get(dateMs(`${istDay(Date.now()).slice(0, 8)}01`)).n },
    recent_requests: reqs.slice(0, 6), reorder: stockRows(user, { kind: 'spare' }).filter((p) => p.reorder_level > 0 && p.stock <= p.reorder_level).slice(0, 8), categories: [...new Set(stockRows(user, { kind: 'spare' }).map((p) => p.category).filter(Boolean))].sort() };
}
const REQ_TABS = { open: 'Open', service: 'Service / AMC', dealer: 'Dealer', shortage: 'Short of stock', done: 'Issued / closed', all: 'All' };
function spareRequests(user, q = {}) {
  guard(user);
  let rows = spareRequestRows(user).filter((r) => search(q, r.id, r.part, r.code, r.customer, r.ticket, r.machine));
  const open = (r) => (r.source === 'service' ? ['pending', 'approved'].includes(r.status) : DEALER_OPEN.includes(r.status));
  const tabOf = (r, k) => ({ open: open(r), service: r.source === 'service', dealer: r.source === 'dealer', shortage: open(r) && num(r.shortage) > 0, done: !open(r), all: true }[k]);
  const counts = Object.fromEntries(Object.keys(REQ_TABS).map((k) => [k, rows.filter((r) => tabOf(r, k)).length]));
  const tab = REQ_TABS[q.tab] ? q.tab : 'open';
  rows = rows.filter((r) => tabOf(r, tab));
  return { tabs: REQ_TABS, tab, counts, ...page(rows, q), can_issue: pp().mayEdit(user) };
}

/* ------------------------------------------------------------------ issue / dispatch */
function dispatchInfo() { return new Map(db.prepare('SELECT * FROM stores_dispatches').all().map((d) => [`${d.ref_type}:${d.ref_id}`, d])); }
function issueRows(user) {
  const nm = names(); const parts = partMap(); const info = dispatchInfo();
  let mi = new Map(); try { mi = new Map(db.prepare('SELECT i.*, m.department, m.order_id, l.qty_requested, l.qty_approved, l.qty_issued, l.description FROM material_issues i JOIN material_requests m ON m.id = i.mr_id JOIN material_request_lines l ON l.id = i.line_id').all().map((r) => [r.id, r])); } catch (_) { /* none */ }
  const spr = new Map(db.prepare('SELECT * FROM spare_part_requests').all().map((r) => [r.id, r]));
  const trf = new Map(db.prepare('SELECT * FROM stock_transfers').all().map((t) => [t.id, t]));
  let rets = new Map(); try { rets = new Map(db.prepare('SELECT * FROM material_returns').all().map((r) => [r.id, r])); } catch (_) { /* none */ }
  return db.prepare("SELECT * FROM stock_movements WHERE type IN ('issue','spare_dispatch','transfer_out','return') ORDER BY created_at DESC, id DESC LIMIT 20000").all().map((m) => {
    const p = parts.get(m.part_id) || {}; const d = info.get(`${m.ref_type}:${m.ref_id}`) || info.get(`movement:${m.id}`) || null;
    const base = { movement_id: m.id, at: m.created_at, part_id: m.part_id, code: p.sku || m.part_id, item: p.name || m.part_id, unit: p.unit || '', qty: Math.abs(num(m.qty)), by: nm.get(m.created_by) || 'System', location: m.location, ref_type: m.ref_type, ref_id: m.ref_id, notes: m.notes,
      dispatch: d ? { id: d.id, courier: d.courier, tracking: d.tracking, vehicle: d.vehicle, address: d.address, recipient: d.recipient, status: d.status, ack_by: d.ack_by, ack_at: d.ack_at, delivered_at: d.delivered_at } : null };
    if (m.type === 'return') { const r = rets.get(m.ref_id) || {}; return { ...base, kind: 'returns', kind_label: 'Return to stock', request: r.mr_id || m.ref_id, recipient: 'Stores', requested: num(r.qty), pending: 0, status: 'Returned' }; }
    if (m.type === 'transfer_out') { const t = trf.get(m.ref_id) || {}; return { ...base, kind: 'transfer', kind_label: 'Store transfer', request: m.ref_id, recipient: t.to_location || '', requested: num(t.qty), pending: 0, status: t.status === 'in_transit' ? 'In transit' : 'Received' }; }
    if (m.ref_type === 'material_issue') {
      const i = mi.get(m.ref_id) || {};
      return { ...base, kind: 'production', kind_label: i.department || 'Production', request: i.mr_id || '', reference: i.order_id || '', recipient: i.received_by || i.department || 'Production', requested: num(i.qty_approved || i.qty_requested), pending: Math.max(num(i.qty_approved) - num(i.qty_issued), 0), status: d && d.ack_at ? 'Received' : 'Issued' };
    }
    if (m.ref_type === 'production_job') return { ...base, kind: 'production', kind_label: 'Production', request: m.ref_id, reference: m.ref_id, recipient: 'Production', requested: base.qty, pending: 0, status: d && d.ack_at ? 'Received' : 'Issued' };
    if (m.ref_type === 'spare_part_request' || m.ref_type === 'spare_request') {
      const r = spr.get(m.ref_id) || {}; const amc = !!amcFor(r.order_id, r.machine_id);
      return { ...base, kind: amc ? 'amc' : 'service', kind_label: amc ? 'AMC' : 'Service', request: m.ref_id, reference: r.service_complaint_id || r.order_id || '', recipient: nm.get(r.requested_by) || 'Service', requested: num(r.qty), pending: 0, status: d ? (d.ack_at ? 'Received' : d.status === 'delivered' ? 'Delivered' : d.courier ? 'Dispatched' : 'Issued') : 'Issued' };
    }
    if (m.ref_type === 'dealer_request') return { ...base, kind: 'dealer', kind_label: 'Dealer', request: m.ref_id, reference: m.ref_id, recipient: d ? d.recipient : 'Dealer', requested: base.qty, pending: 0, status: d ? (d.ack_at ? 'Received' : d.status === 'delivered' ? 'Delivered' : 'Dispatched') : 'Dispatched' };
    return { ...base, kind: 'service', kind_label: 'Other', request: m.ref_id || '', recipient: '', requested: base.qty, pending: 0, status: 'Issued' };
  });
}
function issueList(user, q = {}) {
  guard(user);
  const rg = range(q);
  let rows = issueRows(user).filter((r) => inR(rg, r.at) && (!q.status || r.status === q.status) && search(q, r.request, r.item, r.code, r.recipient, r.reference));
  const counts = Object.fromEntries(Object.keys(ISSUE_TABS).map((k) => [k, k === 'all' ? rows.length : rows.filter((r) => r.kind === k).length]));
  const tab = ISSUE_TABS[q.tab] ? q.tab : 'all';
  if (tab !== 'all') rows = rows.filter((r) => r.kind === tab);
  const all = issueRows(user); const today = istDay(Date.now());
  // Waiting to be issued: approved Material Request lines and approved spare requests.
  let mrWaiting = [];
  try { mrWaiting = db.prepare(`SELECT l.*, m.department, m.order_id, m.priority, m.required_by FROM material_request_lines l JOIN material_requests m ON m.id = l.mr_id WHERE l.status IN ('available','partially_issued') AND l.qty_approved > l.qty_issued`).all(); } catch (_) { mrWaiting = []; }
  const spWaiting = db.prepare("SELECT r.*, p.name AS part_name, p.stock_qty FROM spare_part_requests r LEFT JOIN spare_parts p ON p.id = r.part_id WHERE r.status = 'approved'").all();
  const waiting = [
    ...mrWaiting.map((l) => ({ source: 'mr', id: l.mr_id, line_id: l.id, department: l.department, reference: l.order_id, item: l.description, part_id: l.part_id, approved: num(l.qty_approved), issued: num(l.qty_issued), pending: num(l.qty_approved) - num(l.qty_issued), priority: l.priority })),
    ...spWaiting.map((r) => ({ source: 'spare', id: r.id, department: 'Service', reference: r.service_complaint_id || r.order_id || '', item: r.part_name || r.part_id, part_id: r.part_id, approved: num(r.qty), issued: 0, pending: num(r.qty), stock: num(r.stock_qty) })),
  ];
  return { tabs: ISSUE_TABS, tab, counts, ...page(rows, q), waiting,
    summary: { total: all.length, today: all.filter((r) => istDay(r.at) === today && r.kind !== 'returns').length, dispatched_today: all.filter((r) => istDay(r.at) === today && r.dispatch && r.dispatch.courier).length, pending: waiting.length, in_transit: all.filter((r) => r.status === 'In transit').length, completed: all.filter((r) => ['Received', 'Delivered', 'Returned'].includes(r.status)).length },
    can_issue: pp().mayEdit(user) };
}
/** Courier / delivery details for an issue or dispatch already posted (one record per issue). */
/** A spare request issued from the Purchase panel is booked as 'spare_request'; one dispatched from the Spares screen as 'spare_part_request'. */
const REF_ALIAS = { spare_request: ['spare_request', 'spare_part_request'], spare_part_request: ['spare_request', 'spare_part_request'] };
function issueMovement(refType, refId) {
  const types = REF_ALIAS[refType] || [refType];
  return db.prepare(`SELECT * FROM stock_movements WHERE ref_type IN (${types.map(() => '?').join(',')}) AND ref_id = ? AND qty < 0 ORDER BY id DESC`).get(...types, refId) || null;
}
function recordDispatch(user, body = {}) {
  guardEdit(user);
  const refId = txt(body.ref_id, 60);
  const mv = issueMovement(txt(body.ref_type, 40), refId);
  if (!mv) fail(404, 'No issue or dispatch found for that reference');
  const refType = mv.ref_type;
  const courier = txt(body.courier, 120); const tracking = txt(body.tracking, 120); const vehicle = txt(body.vehicle, 40); const address = txt(body.address, 500); const recipient = txt(body.recipient, 160);
  if (!courier && !vehicle && !recipient) fail(400, 'Enter the courier / transport, the vehicle or the person who collected it');
  const now = Date.now();
  const existing = db.prepare('SELECT * FROM stores_dispatches WHERE ref_type = ? AND ref_id = ?').get(refType, refId);
  if (existing) {
    if (existing.ack_at) fail(409, 'Receipt has been confirmed: the dispatch details are closed');
    db.prepare('UPDATE stores_dispatches SET courier = ?, tracking = ?, vehicle = ?, address = ?, recipient = ?, status = ?, notes = ? WHERE id = ?').run(courier || null, tracking || null, vehicle || null, address || null, recipient || existing.recipient, courier ? 'dispatched' : 'issued', txt(body.notes, 500) || existing.notes, existing.id);
    audit(user, 'stores_dispatch_updated', 'stores_dispatch', existing.id, { before: { courier: existing.courier, tracking: existing.tracking }, after: { courier, tracking } });
    return { id: existing.id };
  }
  const id = db.nextSequentialId('stores_dispatches', 'ISS-');
  db.prepare('INSERT INTO stores_dispatches (id, kind, ref_type, ref_id, part_id, qty, recipient, address, courier, tracking, vehicle, status, notes, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(id, txt(body.kind, 20) || 'issue', refType, refId, mv.part_id, Math.abs(num(mv.qty)), recipient || null, address || null, courier || null, tracking || null, vehicle || null, courier ? 'dispatched' : 'issued', txt(body.notes, 500) || null, user.id, now);
  audit(user, 'stores_dispatch_recorded', 'stores_dispatch', id, { ref_type: refType, ref_id: refId, courier, tracking });
  return { id };
}
/** Delivered / received confirmation. Never assumed: someone records who received it and when. */
function acknowledge(user, body = {}) {
  guardEdit(user);
  const refId = txt(body.ref_id, 60);
  const by = txt(body.received_by, 160); if (by.length < 2) fail(400, 'Enter who received it');
  const mv = issueMovement(txt(body.ref_type, 40), refId);
  if (!mv) fail(404, 'No issue or dispatch found for that reference');
  const refType = mv.ref_type;
  const now = Date.now();
  let d = db.prepare('SELECT * FROM stores_dispatches WHERE ref_type = ? AND ref_id = ?').get(refType, refId);
  if (d && d.ack_at) fail(409, `Receipt was already confirmed by ${d.ack_by}`);
  if (!d) { const id = db.nextSequentialId('stores_dispatches', 'ISS-'); db.prepare("INSERT INTO stores_dispatches (id, kind, ref_type, ref_id, part_id, qty, status, created_by, created_at) VALUES (?,?,?,?,?,?,'issued',?,?)").run(id, 'issue', refType, refId, mv.part_id, Math.abs(num(mv.qty)), user.id, now); d = { id }; }
  db.prepare("UPDATE stores_dispatches SET status = 'delivered', delivered_at = COALESCE(delivered_at, ?), ack_by = ?, ack_note = ?, ack_recorded_by = ?, ack_at = ? WHERE id = ?").run(now, by, txt(body.note, 500) || null, user.id, now, d.id);
  audit(user, 'stores_receipt_acknowledged', 'stores_dispatch', d.id, { ref_type: refType, ref_id: refId, received_by: by });
  return { id: d.id, acknowledged: true };
}
/**
 * Dealer spare dispatch from stock (the dealer request names a part; Stores matches it to a stock item). Stock moves on
 * the one ledger; the dealer request becomes "Dispatched" through the dealer admin service (dealer is notified there).
 * No price or cost is sent to the dealer here.
 */
function dispatchDealerSpare(user, id, body = {}) {
  guardEdit(user);
  const r = db.prepare("SELECT * FROM dealer_requests WHERE id = ? AND type = 'spare_parts'").get(String(id || ''));
  if (!r) fail(404, 'Dealer spare request not found');
  if (!['approved'].includes(r.status)) fail(409, r.status === 'dispatched' ? 'Already dispatched' : 'The dealer request must be approved first (Service / Sales decide the cover and any quotation)');
  const p = db.prepare('SELECT * FROM spare_parts WHERE id = ?').get(String(body.part_id || ''));
  if (!p) fail(400, 'Choose the stock item that matches the dealer request');
  const qty = Number(body.qty || r.quantity);
  if (!Number.isSafeInteger(qty) || qty <= 0 || qty > num(r.quantity)) fail(400, `Quantity must be 1 to ${r.quantity}`);
  const courier = txt(body.courier, 120); if (courier.length < 2) fail(400, 'Enter the courier or transport');
  const avail = Math.max(num(p.stock_qty) - num(reservedAll().get(p.id)), 0);
  if (qty > avail) fail(409, `Only ${avail} ${p.unit || ''} available (the rest is reserved). Raise a purchase request for the shortage.`.replace('  ', ' '));
  const now = Date.now(); const did = db.nextSequentialId('stores_dispatches', 'ISS-');
  db.transaction(() => {
    inv().postMovement(user, p.id, -qty, 'spare_dispatch', { refType: 'dealer_request', refId: r.id, notes: `Dealer ${r.dealer_id}: ${r.part_name} × ${qty}` });
    db.prepare("INSERT INTO stores_dispatches (id, kind, ref_type, ref_id, part_id, qty, recipient, address, courier, tracking, status, notes, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,'dispatched',?,?,?)")
      .run(did, 'dealer', 'dealer_request', r.id, p.id, qty, txt(body.recipient, 160) || r.customer || null, txt(body.address, 500) || null, courier, txt(body.tracking, 120) || null, txt(body.notes, 500) || null, user.id, now);
  }).immediate();
  require('./dealer-admin').setSpare(user, r.id, { status: 'dispatched', note: `Dispatched ${qty} by ${courier}${body.tracking ? `, tracking ${txt(body.tracking, 120)}` : ''}` });
  audit(user, 'dealer_spare_dispatched', 'dealer_request', r.id, { part_id: p.id, qty, dispatch: did, courier });
  return { id: did, request: r.id };
}

/* ------------------------------------------------------------------ dashboard */
function dashboard(user, q = {}) {
  guard(user);
  const rg = range(q); const loc = txt(q.location, 60);
  const prs = prBase(user).filter((r) => (!q.department || lc(r.department) === lc(q.department)) && (!q.status || r.status === q.status));
  const pos = poBase(user);
  const stock = stockRows(user, loc ? { location: loc } : {});
  const reqs = spareRequestRows(user);
  let mrWaiting = 0; try { mrWaiting = db.prepare("SELECT COUNT(DISTINCT mr_id) AS n FROM material_request_lines WHERE status IN ('available','partially_issued') AND qty_approved > qty_issued").get().n; } catch (_) { mrWaiting = 0; }
  const spApproved = reqs.filter((r) => r.source === 'service' && r.status === 'approved').length;
  let adjPending = 0; try { adjPending = db.prepare("SELECT COUNT(*) AS n FROM stock_adjustments WHERE status = 'pending'").get().n; } catch (_) { adjPending = 0; }
  const inspection = db.prepare("SELECT COUNT(*) AS n FROM goods_receipts WHERE inspection_status = 'pending'").get().n;
  const cards = [
    { key: 'pending_prs', label: 'Pending purchase requests', value: prs.filter((r) => ['draft', 'submitted', 'approved'].includes(r.raw_status) && !r.po).length, hint: 'Draft, waiting for approval or approved without a PO', target: { section: 'requests', tab: 'all', status: '' , open: 1 } },
    { key: 'awaiting_approval', label: 'Awaiting approval', value: prs.filter((r) => r.raw_status === 'submitted').length + pos.filter((p) => p.status === 'submitted').length + adjPending, hint: 'Purchase requests, purchase orders and stock adjustments', target: { section: 'requests', tab: 'submitted' } },
    { key: 'open_pos', label: 'Open purchase orders', value: pos.filter((p) => p.open).length, hint: 'Approved, issued or partly received', target: { section: 'orders', tab: 'open' } },
    { key: 'pending_grn', label: 'Pending goods receipts', value: pos.filter((p) => ['sent', 'partly_received'].includes(p.status)).length + inspection, hint: 'Orders awaiting delivery + receipts waiting for inspection', target: { section: 'grn', tab: 'all', view: 'awaiting' } },
    { key: 'low_stock', label: 'Low stock items', value: stock.filter((p) => p.status.key === 'low').length, hint: 'At or below the reorder level', target: { section: 'inventory', tab: 'low' } },
    { key: 'out_of_stock', label: 'Out of stock', value: stock.filter((p) => p.status.key === 'out').length, hint: 'Nothing in stock', target: { section: 'inventory', tab: 'out' } },
    { key: 'pending_issues', label: 'Pending material issues', value: mrWaiting + spApproved, hint: 'Approved material / spare requests not yet issued', target: { section: 'issues', view: 'waiting' } },
    { key: 'pending_spares', label: 'Pending spare requests', value: reqs.filter((r) => (r.source === 'service' ? ['pending', 'approved'].includes(r.status) : DEALER_OPEN.includes(r.status))).length, hint: 'Service, AMC and dealer requests not yet issued', target: { section: 'spares', view: 'requests', tab: 'open' } },
    { key: 'overdue_deliveries', label: 'Overdue supplier deliveries', value: pos.filter((p) => p.late).length, hint: 'Past the expected delivery date', target: { section: 'orders', tab: 'open', late: 1 } },
  ];
  const inPeriod = (at) => inR(rg, at);
  const prStatus = Object.entries(PR_STATUS).map(([k, l]) => ({ label: l, value: prs.filter((r) => r.status === k && inPeriod(r.requested_at)).length })).filter((x) => x.value);
  const poStatus = Object.entries(PO_STATUS).map(([k, l]) => ({ label: l, value: pos.filter((p) => p.status === k && inPeriod(p.created_at)).length })).filter((x) => x.value);
  const byCat = new Map(); for (const p of stock) { const k = p.category || 'No category'; const o = byCat.get(k) || { label: k, items: 0, in_stock: 0, low: 0, out: 0 }; o.items++; o[p.status.key === 'ok' || p.status.key === 'reserved' ? 'in_stock' : p.status.key]++; byCat.set(k, o); }
  const nm = names(); const parts = partMap();
  const recentMoves = db.prepare('SELECT * FROM stock_movements ORDER BY created_at DESC, id DESC LIMIT 8').all().map((m) => ({ at: m.created_at, item: (parts.get(m.part_id) || {}).name || m.part_id, type: MV_LABEL[m.type] || m.type, qty: num(m.qty), ref: m.ref_id, by: nm.get(m.created_by) || 'System' }));
  const upcoming = pos.filter((p) => ['sent', 'partly_received'].includes(p.status) && p.expected_date).sort((a, b) => a.expected_date - b.expected_date).slice(0, 6).map((p) => ({ id: p.id, vendor: p.vendor, expected_date: p.expected_date, pending: p.pending, late: p.late }));
  const critical = stock.filter((p) => p.status.key === 'out' || p.status.key === 'low').sort((a, b) => (a.stock - a.reorder_level) - (b.stock - b.reorder_level)).slice(0, 6).map((p) => ({ id: p.id, code: p.code, name: p.name, stock: p.stock, reorder_level: p.reorder_level, on_order: p.on_order, status: p.status.label }));
  const actions = [
    { label: 'Purchase requests to approve', value: prs.filter((r) => r.can_decide).length, target: { section: 'requests', tab: 'submitted' } },
    { label: 'Purchase orders to approve', value: pos.filter((p) => p.can_decide).length, target: { section: 'orders', tab: 'submitted' } },
    { label: 'Approved requests without a PO', value: prs.filter((r) => r.raw_status === 'approved' && !r.po).length, target: { section: 'requests', tab: 'approved' } },
    { label: 'Approved POs to issue to the supplier', value: pos.filter((p) => p.status === 'approved').length, target: { section: 'orders', tab: 'approved' } },
    { label: 'Receipts waiting for inspection', value: inspection, target: { section: 'grn', tab: 'inspection' } },
    { label: 'Stock adjustments to approve', value: adjPending, target: { section: 'inventory', view: 'adjustments' } },
    { label: 'Transfers to receive', value: num(db.prepare("SELECT COUNT(*) AS n FROM stock_transfers WHERE status = 'in_transit'").get().n), target: { section: 'inventory', view: 'transfers' } },
  ];
  return {
    cards, pr_status: prStatus, po_status: poStatus, inventory: [...byCat.values()].sort((a, b) => b.items - a.items).slice(0, 10),
    recent_prs: prs.filter((r) => inPeriod(r.requested_at)).slice(0, 6).map((r) => ({ id: r.id, item: r.item, department: r.department, status: r.status_label, at: r.requested_at })),
    recent_moves: recentMoves, upcoming, critical, actions,
    options: { departments: [...new Set(prBase(user).map((r) => r.department))], locations: sp().rules().locations, statuses: PR_STATUS },
    can_create: pp().mayEdit(user), can_see_prices: pp().mayPrice(user),
  };
}

/* ------------------------------------------------------------------ reports (existing + new kinds) */
const EXTRA_REPORTS = {
  pr: 'Purchase request report', supplier_performance: 'Supplier performance', pending_delivery: 'Pending deliveries', grn: 'Goods receipt (GRN) report',
  adjustments: 'Stock adjustments', spare_requests: 'Spare-part requests', consumption: 'Department-wise consumption', warehouse: 'Store-wise stock', pending_fulfilment: 'Pending fulfilment',
  expenditure: 'Purchase expenditure',
};
function reportKinds(user) {
  const base = { stock: 'Inventory stock', low_stock: 'Low stock', out_of_stock: 'Out of stock', movements: 'Stock movements', received: 'Goods received (lines)', issued: 'Material issued', returned: 'Returns', pending_mrs: 'Pending material requests', pos: 'Purchase orders', vendor_purchases: 'Vendor-wise purchases', rejected_damaged: 'Rejected / damaged goods', spare_usage: 'Spare-part usage' };
  const out = { ...base, ...EXTRA_REPORTS };
  if (!pp().mayPrice(user)) delete out.expenditure;
  if (sp().mayValuation(user)) out.valuation = 'Stock valuation';
  return out;
}
const d10 = (ms) => (ms ? istDay(ms) : '');
function report(user, kind, q = {}) {
  guard(user);
  if (!EXTRA_REPORTS[kind]) { const r = sp().report(user, kind, q); return { ...r, kinds: reportKinds(user) }; }
  const rg = range(q); let columns; let rows;
  switch (kind) {
    case 'pr': columns = ['PR', 'Date', 'Department', 'Requested by', 'Item', 'Qty', 'Shortage', 'Priority', 'Status', 'PO'];
      rows = prBase(user).filter((r) => inR(rg, r.requested_at) && (!q.status || r.status === q.status) && (!q.department || lc(r.department) === lc(q.department))).map((r) => [r.id, d10(r.requested_at), r.department, r.requested_by || '', r.item, r.qty, r.shortage, r.priority, r.status_label, r.po ? r.po.id : '']); break;
    case 'supplier_performance': {
      columns = ['Supplier', 'POs', 'Delivered', 'On time', 'Late', 'On-time %', 'Qty ordered', 'Qty accepted', 'Rejected / damaged'];
      const g = new Map();
      const disc = new Map(db.prepare("SELECT po_id, SUM(qty) AS q FROM grn_discrepancies WHERE kind IN ('rejected','damaged') GROUP BY po_id").all().map((r) => [r.po_id, num(r.q)]));
      for (const p of poBase(user).filter((x) => inR(rg, x.created_at) && !['draft', 'cancelled', 'rejected'].includes(x.status))) {
        const o = g.get(p.vendor) || { pos: 0, delivered: 0, ontime: 0, late: 0, ordered: 0, accepted: 0, bad: 0 }; o.pos++; o.ordered += p.ordered; o.accepted += p.accepted; o.bad += disc.get(p.id) || 0;
        if (p.status === 'received') { o.delivered++; const last = db.prepare('SELECT MAX(received_at) AS at FROM goods_receipts WHERE po_id = ?').get(p.id).at; if (p.expected_date && last && last > p.expected_date + DAY - 1) o.late++; else o.ontime++; } else if (p.late) o.late++;
        g.set(p.vendor, o);
      }
      rows = [...g.entries()].map(([v, o]) => [v, o.pos, o.delivered, o.ontime, o.late, o.ontime + o.late ? Math.round((o.ontime / (o.ontime + o.late)) * 100) : '', o.ordered, o.accepted, o.bad]); break;
    }
    case 'pending_delivery': columns = ['PO', 'Supplier', 'Expected', 'Ordered', 'Accepted', 'Pending', 'Late'];
      rows = poBase(user).filter((p) => ['sent', 'partly_received', 'approved'].includes(p.status)).map((p) => [p.id, p.vendor, d10(p.expected_date), p.ordered, p.accepted, p.pending, p.late ? 'Yes' : '']); break;
    case 'grn': columns = ['GRN', 'Date', 'PO', 'Supplier', 'Received', 'Accepted', 'Rejected / damaged', 'Inspection', 'Status'];
      rows = grnBase(user).filter((g) => inR(rg, g.received_at)).map((g) => [g.id, d10(g.received_at), g.po_id, g.vendor, g.received, g.accepted, g.rejected, g.inspection, g.status_label]); break;
    case 'adjustments': { const nm = names(); const parts = partMap(); columns = ['Adjustment', 'Date', 'Item', 'Change', 'Reason', 'Status', 'Requested by', 'Decided by'];
      rows = db.prepare('SELECT * FROM stock_adjustments ORDER BY requested_at DESC').all().filter((a) => inR(rg, a.requested_at)).map((a) => [a.id, d10(a.requested_at), (parts.get(a.part_id) || {}).name || a.part_id, a.delta, a.reason, a.status, nm.get(a.requested_by) || '', nm.get(a.decided_by) || '']); break; }
    case 'spare_requests': columns = ['Request', 'Date', 'Source', 'Customer / requester', 'Ticket', 'Part', 'Qty', 'Available', 'Shortage', 'Status'];
      rows = spareRequestRows(user).filter((r) => inR(rg, r.requested_at)).map((r) => [r.id, d10(r.requested_at), r.source === 'dealer' ? 'Dealer' : 'Service', r.source === 'dealer' ? r.requested_by : r.customer, r.ticket || '', r.part, r.qty, r.available == null ? '' : r.available, r.shortage == null ? '' : r.shortage, r.status_label]); break;
    case 'consumption': { columns = ['Department', 'Item', 'Unit', 'Issued', 'Returned', 'Net consumed'];
      const g = new Map();
      for (const r of issueRows(user).filter((x) => inR(rg, x.at))) { const dept = r.kind === 'returns' ? null : r.kind_label; const key = `${dept || ''}|${r.part_id}`; if (!dept) continue; const o = g.get(key) || { dept, item: r.item, unit: r.unit, issued: 0, returned: 0 }; if (r.kind !== 'transfer') o.issued += r.qty; g.set(key, o); }
      try { for (const rt of db.prepare('SELECT r.part_id, r.qty_accepted, m.department, r.inspected_at FROM material_returns r JOIN material_requests m ON m.id = r.mr_id WHERE r.qty_accepted > 0').all()) { if (!inR(rg, rt.inspected_at)) continue; const key = `${rt.department}|${rt.part_id}`; const o = g.get(key); if (o) o.returned += num(rt.qty_accepted); } } catch (_) { /* none */ }
      rows = [...g.values()].filter((o) => o.issued).map((o) => [o.dept, o.item, o.unit, o.issued, o.returned, o.issued - o.returned]); break; }
    case 'warehouse': { columns = ['Store', 'Item', 'Code', 'Unit', 'Quantity'];
      rows = []; for (const p of stockRows(user, {})) for (const l of sp().locationBalances(p.id)) if (num(l.qty)) rows.push([l.location, p.name, p.code, p.unit, num(l.qty)]);
      rows.sort((a, b) => String(a[0]).localeCompare(String(b[0])) || String(a[1]).localeCompare(String(b[1]))); break; }
    case 'pending_fulfilment': columns = ['Source', 'Request', 'Department', 'Reference', 'Item', 'Approved', 'Issued', 'Pending'];
      rows = issueList(user, { size: 100000 }).waiting.map((w) => [w.source === 'mr' ? 'Material request' : 'Spare request', w.id, w.department, w.reference || '', w.item, w.approved, w.issued, w.pending]); break;
    case 'expenditure': { if (!pp().mayPrice(user)) fail(403, 'Purchase values need the purchase price right');
      columns = ['Month', 'POs', 'Value (before tax)', 'Tax', 'Total', 'Received value'];
      const g = new Map(); for (const p of poBase(user).filter((x) => inR(rg, x.created_at) && !['draft', 'cancelled', 'rejected'].includes(x.status))) { const k = istDay(p.created_at).slice(0, 7); const o = g.get(k) || [0, 0, 0, 0, 0]; o[0]++; o[1] += num(p.subtotal); o[2] += num(p.tax); o[3] += num(p.total); o[4] += num(p.received_value); g.set(k, o); }
      rows = [...g.entries()].sort().map(([k, o]) => [k, o[0], Math.round(o[1]), Math.round(o[2]), Math.round(o[3]), Math.round(o[4])]); break; }
    default: fail(400, 'Unknown report');
  }
  return { kind, title: EXTRA_REPORTS[kind], columns, rows, kinds: reportKinds(user), can_export: mayExport(user) };
}
function reportCsv(user, kind, q = {}) {
  if (!EXTRA_REPORTS[kind]) return sp().reportCsv(user, kind, q);
  if (!mayExport(user)) fail(403, 'Downloads need the Export right');
  const r = report(user, kind, q);
  const cell = (v) => { let s = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  audit(user, 'purchase_report_exported', 'report', kind, { rows: r.rows.length, from: q.from || null, to: q.to || null });
  return { filename: `purchase-${kind}-${istDay(Date.now())}.csv`, csv: [r.columns, ...r.rows].map((row) => row.map(cell).join(',')).join('\r\n') };
}

/* ------------------------------------------------------------------ notifications for this panel */
const NOTE_CAT = [[/^purchase:(pr|po)[:]|^stores:(po|pr)/, 'purchase'], [/^(purchase|stores):(grn|low|out|stock|adj|trf|rec|disc)/, 'stock'], [/^(purchase|stores):(issue|spare|mr)|^spare/, 'issue']];
function noteRef(entityId) {
  const m = String(entityId || '').match(/^(?:purchase|stores):([a-z]+):([A-Z]+-[0-9A-Z-]+?)(?::|$)/);
  if (!m) return null;
  const [, kind, id] = m;
  const section = { pr: 'requests', po: 'orders', grn: 'grn', grnmr: 'grn', grnbad: 'grn', grnmis: 'grn', grninsp: 'grn', grnex: 'grn', grnacc: 'grn', trf: 'inventory', issue: 'issues', adj: 'inventory' }[kind] || null;
  return section ? { section, id } : null;
}
function notifications(user, q = {}) {
  ensure();
  const rows = db.prepare('SELECT id, type, entity_id, title, message, status, sent_at, read_at FROM notifications WHERE user_id = ? ORDER BY sent_at DESC, id DESC LIMIT 1000').all(user.id).map((n) => {
    const cat = (NOTE_CAT.find(([re]) => re.test(String(n.entity_id || ''))) || [null, /stock|grn|goods|transfer|adjust/i.test(n.title) ? 'stock' : /purchase|order|PO|PR/.test(n.title) ? 'purchase' : /spare|issue|material/i.test(n.title) ? 'issue' : 'other'])[1];
    const action = /to approve|approve again|waiting for inspection|to receive|ready for invoice/i.test(n.title);
    return { id: n.id, title: n.title, message: n.message, at: n.sent_at, read: n.status === 'read' || !!n.read_at, category: cat, action_required: action, link: noteRef(n.entity_id) };
  });
  const CATS = { all: 'All', action: 'Action required', purchase: 'Purchase', stock: 'Stock / inventory', issue: 'Service / issue', other: 'Others' };
  const tabOf = (n, k) => (k === 'all' ? true : k === 'action' ? n.action_required && !n.read : n.category === k);
  let list = rows.filter((n) => !q.unread || !n.read);
  const counts = Object.fromEntries(Object.keys(CATS).map((k) => [k, list.filter((n) => tabOf(n, k)).length]));
  const tab = CATS[q.tab] ? q.tab : 'all';
  list = list.filter((n) => tabOf(n, tab));
  return { tabs: CATS, tab, counts, unread: rows.filter((n) => !n.read).length, total: rows.length, ...page(list, q) };
}

/* ------------------------------------------------------------------ PDF documents (pdfkit, nothing is sent) */
function pdfDoc(title, build) {
  const PDFDocument = require('pdfkit');
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40 }); const chunks = [];
    doc.on('data', (c) => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
    doc.fillColor('#0b2a5b').fontSize(16).text('TECHNOPAC', { continued: true }).fillColor('#333').fontSize(10).text('   Purchase / Stores', { baseline: 'alphabetic' });
    doc.moveDown(0.4).fillColor('#000').fontSize(14).text(title).moveDown(0.6).fontSize(9.5);
    build(doc);
    doc.moveDown(1.2).fontSize(8).fillColor('#666').text(`Generated by Technopac CRM on ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}. Internal document: not sent to anyone by the CRM.`);
    doc.end();
  });
}
function kv(doc, pairs) { for (const [k, v] of pairs) if (v !== undefined && v !== null && v !== '') doc.font('Helvetica-Bold').text(`${k}: `, { continued: true }).font('Helvetica').text(String(v)); doc.moveDown(0.5); }
function grid(doc, head, rows, widths) {
  const x0 = doc.page.margins.left; let y = doc.y;
  const line = (cells, bold) => { let x = x0; const h = Math.max(...cells.map((c, i) => doc.heightOfString(String(c == null ? '' : c), { width: widths[i] - 4 }))) + 4; if (y + h > doc.page.height - 60) { doc.addPage(); y = doc.y; } cells.forEach((c, i) => { doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').text(String(c == null ? '' : c), x + 2, y + 2, { width: widths[i] - 4 }); x += widths[i]; }); y += h; doc.moveTo(x0, y).lineTo(x0 + widths.reduce((a, b) => a + b, 0), y).strokeColor('#ccc').stroke(); };
  line(head, true); rows.forEach((r) => line(r)); doc.x = x0; doc.y = y + 6;
}
const inr = (v) => (v == null ? '' : `Rs ${num(v).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);
async function poPdf(user, id) {
  const p = poDetail(user, id);
  if (!['approved', 'sent', 'partly_received', 'received'].includes(p.status)) fail(409, 'The PO document is available once the purchase order is approved');
  const price = pp().mayPrice(user);
  const v = db.prepare('SELECT name, gstin, address, city, state, phone, email FROM vendors WHERE id = ?').get(p.vendor_id) || {};
  audit(user, 'purchase_order_pdf', 'purchase_order', p.id, { revision: p.revision });
  return { name: `${p.id}.pdf`, buf: await pdfDoc(`Purchase order ${p.id}${p.revision ? ` (revision ${p.revision})` : ''}`, (doc) => {
    kv(doc, [['Supplier', v.name], ['GSTIN', v.gstin], ['Address', [v.address, v.city, v.state].filter(Boolean).join(', ')], ['PO date', d10(p.created_at)], ['Expected delivery', d10(p.expected_date)], ['Purchase request', p.pr_id], ['Approved by', p.decided_by], ['Status', p.status_label]]);
    grid(doc, price ? ['#', 'Code', 'Description', 'Qty', 'Unit', 'Rate', 'Tax %', 'Amount'] : ['#', 'Code', 'Description', 'Qty', 'Unit'], p.lines.map((l, i) => (price ? [i + 1, l.code, l.description, l.qty, l.unit, inr(l.unit_price), l.tax_pct == null ? '' : l.tax_pct, inr(l.amount)] : [i + 1, l.code, l.description, l.qty, l.unit])), price ? [24, 60, 170, 40, 40, 70, 40, 71] : [30, 90, 290, 50, 55]);
    if (price) kv(doc, [['Sub-total', inr(p.subtotal)], ['Tax', inr(p.tax)], ['Total', inr(p.total)]]);
    kv(doc, [['Terms', p.terms], ['Payment terms', p.payment_terms]]);
  }) };
}
async function grnPdf(user, id) {
  const g = grnDetail(user, id);
  audit(user, 'goods_receipt_pdf', 'goods_receipt', g.id, {});
  return { name: `${g.id}.pdf`, buf: await pdfDoc(`Goods receipt note ${g.id}`, (doc) => {
    kv(doc, [['Purchase order', g.po_id], ['Supplier', g.vendor], ['Received on', d10(g.received_at)], ['Delivery note / challan', g.reference], ['Received by', g.received_by], ['Inspection', g.inspection], ['Status', g.status_label]]);
    grid(doc, ['#', 'Code', 'Description', 'Ordered', 'Received', 'Accepted', 'Rejected', 'Damaged', 'Store'], g.lines.map((l, i) => [i + 1, l.code, l.description, l.ordered, l.received, l.accepted, l.rejected, l.damaged, l.location || '']), [22, 55, 150, 45, 50, 50, 45, 45, 53]);
    if (g.discrepancies.length) kv(doc, [['Discrepancies', g.discrepancies.map((d) => `${d.kind} ${d.qty} (${d.status})`).join('; ')]]);
    kv(doc, [['Remarks', g.notes]]);
  }) };
}
async function issuePdf(user, refType, refId) {
  guard(user);
  const types = REF_ALIAS[refType] || [refType];
  const r = issueRows(user).find((x) => types.includes(x.ref_type) && String(x.ref_id) === String(refId));
  if (!r) fail(404, 'Issue not found');
  audit(user, 'issue_slip_pdf', 'stock_movement', r.movement_id, { ref_type: refType, ref_id: refId });
  return { name: `issue-${refId}.pdf`, buf: await pdfDoc(r.dispatch && r.dispatch.courier ? `Dispatch note ${r.dispatch.id || refId}` : `Material issue slip ${r.dispatch ? r.dispatch.id : refId}`, (doc) => {
    kv(doc, [['Type', r.kind_label], ['Request', r.request], ['Reference', r.reference], ['Issued to', r.recipient], ['Issued on', d10(r.at)], ['Issued by', r.by], ['Store', r.location]]);
    grid(doc, ['Code', 'Item', 'Unit', 'Quantity'], [[r.code, r.item, r.unit, r.qty]], [90, 260, 70, 95]);
    if (r.dispatch) kv(doc, [['Courier / transport', r.dispatch.courier], ['Tracking', r.dispatch.tracking], ['Vehicle', r.dispatch.vehicle], ['Address', r.dispatch.address], ['Received by', r.dispatch.ack_by], ['Received on', d10(r.dispatch.ack_at)]]);
    doc.moveDown(1.5).text('Issued by: ____________________        Received by: ____________________');
  }) };
}

/* ------------------------------------------------------------------ notices + sweep */
function ring(userIds, key, title, message) {
  const { insertNotification } = require('../routes/notifications');
  let n = 0;
  for (const uid of new Set([...userIds].map(Number).filter(Boolean))) {
    // One notice per event and person: the key has no time in it, so refreshes, retries and the hourly sweep never repeat it.
    try { if (insertNotification('order_event', 0, { entity_id: `purchase:${key}:${uid}`, lead_id: null, user_id: uid, due_at: null, title, message })) n++; } catch (_) { /* never block */ }
  }
  return n;
}
function storesIds(except) { return db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'purchase_stores'").all().map((u) => u.id).filter((x) => Number(x) !== Number(except)); }
function accountsIds() { return db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'accounts'").all().map((u) => u.id); }
function approversOf(except) {
  return db.prepare("SELECT * FROM users WHERE is_active = 1 AND (tier IN ('purchase_stores','super_admin') OR role = 'admin')").all().filter((u) => Number(u.id) !== Number(except) && pp().mayApprove(u)).map((u) => u.id);
}
/** Hourly: deliveries due / overdue, approvals and issues waiting, spare requests delayed. Each notice once per record and day. */
function runSweep(now = Date.now()) {
  ensure();
  const r = rules(); const day = istDay(now); let sent = 0;
  const esc = r.escalation_user_ids;
  const pos = db.prepare("SELECT p.*, v.name AS vendor_name FROM purchase_orders p LEFT JOIN vendors v ON v.id = p.vendor_id WHERE p.status IN ('sent','partly_received') AND p.expected_date IS NOT NULL").all();
  for (const p of pos) {
    const owners = [p.created_by, ...storesIds(null)];
    // Overdue: the existing stores sweep (stores-plan.runStoresSweep) already tells the PO creator and Stores once a day;
    // here only the Super Admin's extra escalation people are added, so nobody gets the same notice twice.
    if (p.expected_date < now) { if (esc.length) sent += ring(esc, `po:${p.id}:overdue:${day}`, `Supplier delivery overdue: ${p.id}`, `${p.vendor_name || ''}: expected ${istDay(p.expected_date)}. Follow up with the supplier.`); }
    else if (p.expected_date - now <= num(r.delivery_reminder_days) * DAY) sent += ring(owners, `po:${p.id}:due:${istDay(p.expected_date)}`, `Supplier delivery due: ${p.id}`, `${p.vendor_name || ''}: expected ${istDay(p.expected_date)}.`);
  }
  const waitDays = num(r.approval_reminder_days) * DAY;
  for (const x of db.prepare("SELECT id, submitted_at, requested_by FROM purchase_requests WHERE status = 'submitted'").all()) if (x.submitted_at && now - x.submitted_at >= waitDays) sent += ring([...approversOf(x.requested_by), ...esc], `pr:${x.id}:waiting:${day}`, `Purchase request ${x.id} waiting for approval`, `Submitted ${istDay(x.submitted_at)}.`);
  for (const x of db.prepare("SELECT id, submitted_at, created_by FROM purchase_orders WHERE status = 'submitted'").all()) if (x.submitted_at && now - x.submitted_at >= waitDays) sent += ring([...approversOf(x.created_by), ...esc], `po:${x.id}:waiting:${day}`, `Purchase order ${x.id} waiting for approval`, `Submitted ${istDay(x.submitted_at)}.`);
  try { for (const a of db.prepare("SELECT id, requested_at, requested_by FROM stock_adjustments WHERE status = 'pending'").all()) if (now - a.requested_at >= waitDays) sent += ring(approversOf(a.requested_by), `adj:${a.id}:waiting:${day}`, `Stock adjustment ${a.id} waiting for approval`, `Requested ${istDay(a.requested_at)}.`); } catch (_) { /* none */ }
  const issueDays = num(r.issue_overdue_days) * DAY;
  try { for (const m of db.prepare(`SELECT DISTINCT m.id, m.reviewed_at FROM material_requests m JOIN material_request_lines l ON l.mr_id = m.id WHERE l.status IN ('available','partially_issued') AND l.qty_approved > l.qty_issued`).all()) if (m.reviewed_at && now - m.reviewed_at >= issueDays) sent += ring(storesIds(null), `issue:${m.id}:waiting:${day}`, `Material issue pending: ${m.id}`, 'Approved material is waiting to be issued.'); } catch (_) { /* none */ }
  const spDays = num(r.spare_delay_days) * DAY;
  for (const s of db.prepare("SELECT id, created_at, decided_at, status FROM spare_part_requests WHERE status IN ('pending','approved')").all()) if (now - (s.decided_at || s.created_at) >= spDays) sent += ring([...storesIds(null), ...esc], `spare:${s.id}:delay:${day}`, `Spare request ${s.id} delayed`, s.status === 'approved' ? 'Approved but not issued yet.' : 'Waiting for a decision.');
  for (const t of db.prepare("SELECT id, to_location, created_at FROM stock_transfers WHERE status = 'in_transit'").all()) if (now - t.created_at >= DAY) sent += ring(storesIds(null), `trf:${t.id}:waiting:${day}`, `Transfer ${t.id} not received yet`, `Expected at ${t.to_location}.`);
  return { sent };
}

module.exports = {
  ensure, rules, saveRules, settings, DEFAULT_RULES, RULES_KEY, PR_STATUS, PO_STATUS,
  dashboard, prList, prDetail, stockCheck, createPr, poList, poDetail, amendPo, grnList, grnDetail, receive, inspect, resolveExcess,
  stockList, movementList, itemDetail, transferList, transfer, receiveTransfer, sparesList, spareRequests, issueList, recordDispatch, acknowledge, dispatchDealerSpare,
  reportKinds, report, reportCsv, notifications, poPdf, grnPdf, issuePdf, runSweep, reservedAll, stockFigures,
};
