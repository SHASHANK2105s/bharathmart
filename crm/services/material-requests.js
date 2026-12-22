'use strict';

/**
 * Material Requests (MR), shared by the Production (2.12) and Purchase / Stores (2.13) panels. 3 Dec 2026.
 *
 * One MR record, seen identically by both panels:
 *  - Production (or Service / Stores) raises an MR for one order / job with one or more lines (material + code + qty).
 *  - Stores reviews it, checks stock, approves lines for issue (that quantity becomes RESERVED), rejects lines, or sends
 *    the shortfall to Purchase (a purchase request is created and linked).
 *  - Stores issues approved quantities, fully or in parts. Every issue is a ledger movement (services/inventory.js), so
 *    stock, the MR line, and the linked production BOM line update together. Production sees it but cannot edit it.
 *  - Returns are recorded against an issue and inspected by Stores; only the accepted quantity goes back to stock.
 *  - The requested quantity is never silently changed: a change is an adjustment with a reason, approved by a second
 *    person with approval rights, and kept in material_request_adjustments + the audit log.
 *
 * MR statuses: submitted, under_review, available, partially_issued, issued, purchase_required, rejected, completed.
 * The status is recomputed from the lines after every action (except completed, which is a deliberate close).
 */

const db = require('../db');
const inventory = require('./inventory');

const STATUSES = ['submitted', 'under_review', 'available', 'partially_issued', 'issued', 'purchase_required', 'rejected', 'completed'];
const STATUS_LABEL = { submitted: 'Submitted', under_review: 'Under review', available: 'Available', partially_issued: 'Partially issued', issued: 'Issued', purchase_required: 'Purchase required', rejected: 'Rejected', completed: 'Completed' };
const LINE_STATUSES = ['pending', 'available', 'partially_issued', 'issued', 'purchase_required', 'rejected'];
const PRIORITIES = ['normal', 'high', 'urgent'];
const DEPARTMENTS = { production: 'Production', service: 'Service', stores: 'Stores' };
const STORE_TIERS = ['purchase_stores', 'super_admin'];
const CONDITIONS = ['good', 'damaged', 'unusable'];

const fail = (status, message, extra) => { const e = new Error(message); e.status = status; if (extra) e.extra = extra; throw e; };
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const txt = (v, max = 1000) => String(v == null ? '' : v).trim().slice(0, max);
const whole = (v, label, allowZero) => {
  const q = Number(v);
  if (!Number.isSafeInteger(q) || q < 0 || (!allowZero && q === 0) || q > 1e7) fail(400, `${label} must be a whole number${allowZero ? '' : ' above zero'}`);
  return q;
};
const dateMs = (v) => {
  if (v == null || v === '') return null;
  const t = typeof v === 'number' ? v : Date.parse(String(v).length === 10 ? `${v}T00:00:00` : v);
  return Number.isFinite(t) ? t : NaN;
};
const perm = (user, module, right) => { try { return require('./rbac-discount-engine').checkModulePermission(user, module, right); } catch (_) { return false; } };
const isAdmin = (user) => !!user && (user.tier === 'super_admin' || user.role === 'admin');
/** Stores staff (Purchase / Stores tier or Super Admin) with edit rights on inventory. */
const mayStores = (user) => !!user && (STORE_TIERS.includes(user.tier) || user.role === 'admin') && (perm(user, 'purchase_inventory', 'E') || isAdmin(user));
/** Stores staff who may approve / reject lines and approve quantity adjustments. */
const mayStoresApprove = (user) => mayStores(user) && (perm(user, 'purchase_inventory', 'A') || isAdmin(user));
/** Who may raise an MR, and for which department. */
function departmentOf(user) {
  if (!user) return null;
  if (user.tier === 'production') return perm(user, 'production_qc', 'C') || perm(user, 'production_qc', 'E') ? 'production' : null;
  if (['service_manager', 'service_engineer'].includes(user.tier)) return perm(user, 'purchase_inventory', 'C') ? 'service' : null;
  if (STORE_TIERS.includes(user.tier) || user.role === 'admin') return 'stores';
  return null;
}
const mayRaise = (user) => !!departmentOf(user);
/** Stock figures are shown to Stores, Production and Service (no prices anywhere in this module). */
const maySeeStock = (user) => mayStores(user) || (!!user && ['production', 'service_manager', 'service_engineer'].includes(user.tier) && perm(user, 'purchase_inventory', 'V'));

const audit = (user, action, id, details) => { try { require('../routes/audit-log').audit(user.id, action, 'material_request', id, details); } catch (_) { /* audit never blocks */ } };
function notify(userIds, key, title, message, leadId) {
  const { insertNotification } = require('../routes/notifications');
  const now = Date.now(); let n = 0;
  for (const uid of new Set([...userIds].map(Number).filter(Boolean))) {
    try { if (insertNotification('order_event', 0, { entity_id: `mr:${key}:${uid}:${now}`, lead_id: leadId || null, user_id: uid, due_at: null, title, message })) n++; } catch (_) { /* never block */ }
  }
  return n;
}
const tierUsers = (tiers, except) => db.prepare(`SELECT id FROM users WHERE is_active = 1 AND tier IN (${tiers.map(() => '?').join(',')})`).all(...tiers).map((u) => u.id).filter((x) => Number(x) !== Number(except));
const storesTeam = (except) => tierUsers(['purchase_stores'], except);

let ready = false;
function ensureSchema() {
  if (ready) return;
  inventory.ensureSchema();
  try { require('./production-panel').ensureSchema(); } catch (_) { /* production tables optional */ }
  db.exec(`
    CREATE TABLE IF NOT EXISTS material_requests (
      id TEXT PRIMARY KEY, department TEXT NOT NULL DEFAULT 'production', order_id TEXT, stage TEXT, reason TEXT, remarks TEXT,
      priority TEXT NOT NULL DEFAULT 'normal', required_by INTEGER, status TEXT NOT NULL DEFAULT 'submitted',
      requested_by INTEGER NOT NULL, requested_at INTEGER NOT NULL, reviewed_by INTEGER, reviewed_at INTEGER,
      completed_by INTEGER, completed_at INTEGER, rejected_reason TEXT, client_key TEXT, updated_by INTEGER, updated_at INTEGER);
    CREATE INDEX IF NOT EXISTS idx_mr_status ON material_requests(status);
    CREATE INDEX IF NOT EXISTS idx_mr_order ON material_requests(order_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_mr_client_key ON material_requests(requested_by, client_key) WHERE client_key IS NOT NULL;
    CREATE TABLE IF NOT EXISTS material_request_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT, mr_id TEXT NOT NULL, part_id TEXT, item_code TEXT, description TEXT NOT NULL, unit TEXT,
      qty_original INTEGER NOT NULL, qty_requested INTEGER NOT NULL, qty_approved INTEGER NOT NULL DEFAULT 0, qty_issued INTEGER NOT NULL DEFAULT 0,
      qty_purchase INTEGER NOT NULL DEFAULT 0, qty_returned INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'pending',
      production_material_id INTEGER, pr_id TEXT, remarks TEXT, decision_note TEXT, decided_by INTEGER, decided_at INTEGER);
    CREATE INDEX IF NOT EXISTS idx_mr_lines_mr ON material_request_lines(mr_id);
    CREATE INDEX IF NOT EXISTS idx_mr_lines_part ON material_request_lines(part_id, status);
    CREATE TABLE IF NOT EXISTS material_issues (
      id TEXT PRIMARY KEY, mr_id TEXT NOT NULL, line_id INTEGER NOT NULL, part_id TEXT NOT NULL, qty INTEGER NOT NULL,
      issued_by INTEGER NOT NULL, received_by TEXT, location TEXT, remarks TEXT, client_key TEXT, created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_mr_issues_mr ON material_issues(mr_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_mr_issue_client_key ON material_issues(issued_by, client_key) WHERE client_key IS NOT NULL;
    CREATE TABLE IF NOT EXISTS material_returns (
      id TEXT PRIMARY KEY, issue_id TEXT NOT NULL, mr_id TEXT NOT NULL, line_id INTEGER NOT NULL, part_id TEXT NOT NULL, qty INTEGER NOT NULL,
      condition TEXT NOT NULL DEFAULT 'good', remarks TEXT, returned_by INTEGER NOT NULL, created_at INTEGER NOT NULL,
      inspection TEXT NOT NULL DEFAULT 'pending', qty_accepted INTEGER, inspected_by INTEGER, inspected_at INTEGER, inspection_note TEXT);
    CREATE INDEX IF NOT EXISTS idx_mr_returns_mr ON material_returns(mr_id);
    CREATE TABLE IF NOT EXISTS material_request_adjustments (
      id INTEGER PRIMARY KEY AUTOINCREMENT, mr_id TEXT NOT NULL, line_id INTEGER NOT NULL, old_qty INTEGER NOT NULL, new_qty INTEGER NOT NULL,
      reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', requested_by INTEGER NOT NULL, requested_at INTEGER NOT NULL,
      decided_by INTEGER, decided_at INTEGER, decision_note TEXT);
    CREATE INDEX IF NOT EXISTS idx_mr_adjust_mr ON material_request_adjustments(mr_id);
  `);
  ready = true;
}

/* ------------------------------------------------------------------ read model */

const names = () => new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [u.id, u.name]));
const getMr = (id) => { const r = db.prepare('SELECT * FROM material_requests WHERE id = ?').get(String(id || '')); if (!r) fail(404, 'Material request not found'); return r; };
const linesOf = (mrId) => db.prepare('SELECT * FROM material_request_lines WHERE mr_id = ? ORDER BY id').all(mrId);
const pendingOf = (l) => Math.max(num(l.qty_requested) - num(l.qty_issued), 0);

/** Who sees which MR: Stores + Super Admin all; Production all production MRs; everyone else their own. */
function visible(mr, user) {
  if (!user) return false;
  if (mayStores(user) || isAdmin(user) || (STORE_TIERS.includes(user.tier))) return true;
  if (user.tier === 'production') return mr.department === 'production' || Number(mr.requested_by) === Number(user.id);
  if (user.tier === 'service_manager') return mr.department === 'service' || Number(mr.requested_by) === Number(user.id);
  return Number(mr.requested_by) === Number(user.id);
}
const mayView = (user) => mayStores(user) || mayRaise(user) || (!!user && STORE_TIERS.includes(user.tier));
function guardView(user) { ensureSchema(); if (!mayView(user)) fail(403, 'Material Requests are for Production, Service and Stores'); }

function lineStatus(l) {
  if (l.status === 'rejected') return 'rejected';
  const target = num(l.qty_requested);
  if (target > 0 && num(l.qty_issued) >= target) return 'issued';
  if (num(l.qty_issued) > 0) return 'partially_issued';
  if (num(l.qty_approved) > 0) return 'available';
  if (num(l.qty_purchase) > 0) return 'purchase_required';
  return 'pending';
}
function headerStatus(mr, lines) {
  if (mr.status === 'completed') return 'completed';
  const active = lines.filter((l) => l.status !== 'rejected');
  if (!active.length) return 'rejected';
  if (active.every((l) => l.status === 'issued')) return 'issued';
  if (active.some((l) => num(l.qty_issued) > 0)) return 'partially_issued';
  // A shortfall still on order with Purchase shows as Purchase required, even when part of that line is approved.
  if (active.some((l) => l.status === 'purchase_required' || (num(l.qty_purchase) > 0 && l.status !== 'issued'))) return 'purchase_required';
  if (active.some((l) => l.status === 'available')) return 'available';
  return mr.reviewed_at ? 'under_review' : 'submitted';
}
/** Recomputes every line status and the MR status; returns the new MR status. */
function refresh(mrId, user) {
  const mr = getMr(mrId);
  const lines = linesOf(mrId);
  const upd = db.prepare('UPDATE material_request_lines SET status = ? WHERE id = ?');
  for (const l of lines) { const s = lineStatus(l); if (s !== l.status) { upd.run(s, l.id); l.status = s; } }
  const status = headerStatus(mr, lines);
  if (status !== mr.status) db.prepare('UPDATE material_requests SET status = ?, updated_by = ?, updated_at = ? WHERE id = ?').run(status, user ? user.id : null, Date.now(), mr.id);
  // Production BOM lines follow the issue state (Production sees it, cannot edit it here).
  for (const l of lines) {
    if (!l.production_material_id) continue;
    const pm = { issued: 'issued', partially_issued: 'available', available: 'available', purchase_required: 'ordered' }[l.status];
    if (pm) { try { db.prepare('UPDATE production_materials SET status = ?, part_id = COALESCE(part_id, ?), updated_at = ? WHERE id = ? AND status != ?').run(pm, l.part_id, Date.now(), l.production_material_id, pm); } catch (_) { /* table optional */ } }
  }
  return status;
}

function present(mr, user, nm, opts = {}) {
  const seeStock = maySeeStock(user);
  const reserved = seeStock ? inventory.reservedMap() : new Map();
  const lines = linesOf(mr.id).map((l) => {
    const out = {
      id: l.id, part_id: l.part_id, item_code: l.item_code, description: l.description, unit: l.unit,
      qty_original: l.qty_original, qty_requested: l.qty_requested, qty_approved: l.qty_approved, qty_issued: l.qty_issued,
      qty_pending: pendingOf(l), qty_purchase: l.qty_purchase, qty_returned: l.qty_returned,
      reserved_unissued: Math.max(num(l.qty_approved) - num(l.qty_issued), 0),
      status: l.status, status_label: { pending: 'Waiting for review', available: 'Approved for issue', partially_issued: 'Partially issued', issued: 'Issued', purchase_required: 'Purchase required', rejected: 'Rejected' }[l.status] || l.status,
      production_material_id: l.production_material_id, pr_id: l.pr_id, remarks: l.remarks, decision_note: l.decision_note,
    };
    if (seeStock && l.part_id) {
      const p = db.prepare('SELECT stock_qty, location FROM spare_parts WHERE id = ?').get(l.part_id);
      if (p) { const r = reserved.get(l.part_id) || 0; out.in_stock = num(p.stock_qty); out.reserved_total = r; out.available_stock = Math.max(num(p.stock_qty) - r, 0); out.location = p.location || null; }
    }
    return out;
  });
  const base = {
    id: mr.id, department: mr.department, department_label: DEPARTMENTS[mr.department] || mr.department, order_id: mr.order_id, stage: mr.stage,
    reason: mr.reason, remarks: mr.remarks, priority: mr.priority, required_by: mr.required_by, status: mr.status, status_label: STATUS_LABEL[mr.status] || mr.status,
    requested_by: mr.requested_by, requested_by_name: nm.get(mr.requested_by) || null, requested_at: mr.requested_at,
    reviewed_by_name: mr.reviewed_by ? nm.get(mr.reviewed_by) || null : null, reviewed_at: mr.reviewed_at,
    completed_at: mr.completed_at, rejected_reason: mr.rejected_reason, updated_at: mr.updated_at,
    overdue: !!(mr.required_by && mr.required_by < Date.now() && !['issued', 'completed', 'rejected'].includes(mr.status)),
    lines, line_count: lines.length,
  };
  try { const o = mr.order_id ? db.prepare('SELECT o.id, l.company, l.name FROM orders o LEFT JOIN leads l ON l.id = o.lead_id WHERE o.id = ?').get(mr.order_id) : null; base.customer = o ? (o.company || o.name || null) : null; } catch (_) { base.customer = null; }
  if (opts.detail) {
    base.issues = db.prepare('SELECT * FROM material_issues WHERE mr_id = ? ORDER BY created_at').all(mr.id).map((i) => ({ ...i, issued_by_name: nm.get(i.issued_by) || null, client_key: undefined }));
    base.returns = db.prepare('SELECT * FROM material_returns WHERE mr_id = ? ORDER BY created_at').all(mr.id).map((r) => ({ ...r, returned_by_name: nm.get(r.returned_by) || null, inspected_by_name: r.inspected_by ? nm.get(r.inspected_by) || null : null }));
    base.adjustments = db.prepare('SELECT * FROM material_request_adjustments WHERE mr_id = ? ORDER BY id').all(mr.id).map((a) => ({ ...a, requested_by_name: nm.get(a.requested_by) || null, decided_by_name: a.decided_by ? nm.get(a.decided_by) || null : null }));
    base.history = db.prepare("SELECT action, actor_id, details, created_at FROM audit_logs WHERE entity_type = 'material_request' AND entity_id = ? ORDER BY created_at, id").all(mr.id).map((h) => ({ ...h, actor_name: nm.get(h.actor_id) || null, details: (() => { try { return JSON.parse(h.details); } catch (_) { return h.details; } })() }));
    base.can = actionsFor(mr, user, lines);
  }
  return base;
}
function actionsFor(mr, user, lines) {
  const open = !['completed', 'rejected'].includes(mr.status);
  const stores = mayStores(user);
  const own = Number(mr.requested_by) === Number(user.id);
  return {
    review: open && stores && mr.status === 'submitted',
    decide: open && mayStoresApprove(user),
    issue: open && stores && lines.some((l) => num(l.qty_approved) > num(l.qty_issued)),
    purchase: open && stores,
    reject: open && mayStoresApprove(user) && lines.every((l) => num(l.qty_issued) === 0),
    return: (stores || own || (user.tier === 'production' && mr.department === 'production')) && lines.some((l) => num(l.qty_issued) > num(l.qty_returned)),
    inspect_returns: stores,
    adjust: open && (stores || own),
    approve_adjustments: mayStoresApprove(user),
    complete: mr.status === 'issued' && (stores || own),
  };
}

function list(user, q = {}) {
  guardView(user);
  const nm = names();
  let rows = db.prepare('SELECT * FROM material_requests ORDER BY requested_at DESC').all().filter((r) => visible(r, user));
  const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  for (const r of rows) counts[r.status] = (counts[r.status] || 0) + 1;
  if (q.status && q.status !== 'all') {
    if (q.status === 'open') rows = rows.filter((r) => !['completed', 'rejected', 'issued'].includes(r.status));
    else if (q.status === 'awaiting_review') rows = rows.filter((r) => ['submitted', 'under_review'].includes(r.status));
    else rows = rows.filter((r) => r.status === q.status);
  }
  if (q.department) rows = rows.filter((r) => r.department === q.department);
  if (q.order_id) rows = rows.filter((r) => String(r.order_id || '').toLowerCase().includes(String(q.order_id).toLowerCase()));
  if (q.priority) rows = rows.filter((r) => r.priority === q.priority);
  const from = dateMs(q.from); const to = dateMs(q.to);
  if (from) rows = rows.filter((r) => r.requested_at >= from);
  if (to) rows = rows.filter((r) => r.requested_at < to + 86400000);
  return {
    items: rows.slice(0, 500).map((r) => present(r, user, nm)),
    counts, total: Object.values(counts).reduce((a, b) => a + b, 0),
    statuses: STATUSES.map((s) => ({ key: s, label: STATUS_LABEL[s] })),
    can_raise: mayRaise(user), can_manage: mayStores(user), can_approve: mayStoresApprove(user), can_see_stock: maySeeStock(user),
  };
}
function detail(user, id) {
  guardView(user);
  const mr = getMr(id);
  if (!visible(mr, user)) fail(404, 'Material request not found');
  return present(mr, user, names(), { detail: true });
}
/** Stock items for the MR form (no prices). */
function options(user) {
  guardView(user);
  const seeStock = maySeeStock(user);
  const reserved = seeStock ? inventory.reservedMap() : new Map();
  const items = db.prepare('SELECT id, name, sku, unit, stock_qty, category, item_kind FROM spare_parts ORDER BY name').all().map((p) => {
    const o = { id: p.id, name: p.name, sku: p.sku, unit: p.unit, category: p.category, kind: p.item_kind };
    if (seeStock) { const r = reserved.get(p.id) || 0; o.in_stock = num(p.stock_qty); o.available = Math.max(num(p.stock_qty) - r, 0); }
    return o;
  });
  let orders = [];
  try {
    const visibleOrder = require('../routes/orders').visibleOrder;
    orders = db.prepare("SELECT o.id, o.stage, o.lead_id, l.company, l.name FROM orders o LEFT JOIN leads l ON l.id = o.lead_id WHERE o.confirmation_status = 'confirmed' AND COALESCE(o.dispatch_status,'') != 'dispatched' ORDER BY o.order_date DESC LIMIT 300").all()
      .filter((o) => mayStores(user) || user.tier === 'production' || isAdmin(user) || visibleOrder(o, user)).map((o) => ({ id: o.id, customer: o.company || o.name || null, stage: o.stage }));
  } catch (_) { orders = []; }
  return { items, orders, priorities: PRIORITIES, departments: DEPARTMENTS, department: departmentOf(user) };
}

/* ------------------------------------------------------------------ actions */

function create(user, body = {}) {
  ensureSchema();
  const department = departmentOf(user);
  if (!department) fail(403, 'You cannot raise Material Requests');
  const clientKey = txt(body.client_key, 80) || null;
  if (clientKey) {
    const dup = db.prepare('SELECT id FROM material_requests WHERE requested_by = ? AND client_key = ?').get(user.id, clientKey);
    if (dup) return { ...detail(user, dup.id), duplicate: true };
  }
  const priority = PRIORITIES.includes(body.priority) ? body.priority : 'normal';
  const requiredBy = dateMs(body.required_by);
  if (Number.isNaN(requiredBy)) fail(400, 'Required-by date is not valid');
  if (requiredBy && requiredBy < new Date(new Date().toDateString()).getTime()) fail(400, 'The required-by date cannot be in the past');
  const reason = txt(body.reason, 500);
  const orderId = txt(body.order_id, 40) || null;
  let order = null;
  if (orderId) {
    order = db.prepare('SELECT id, lead_id, confirmation_status, dispatch_status FROM orders WHERE id = ?').get(orderId);
    if (!order) fail(400, 'Order not found');
    if (order.confirmation_status !== 'confirmed') fail(409, 'Materials are requested only for confirmed orders');
  }
  if (department === 'production' && !orderId) fail(400, 'Choose the order this material is for');
  if (!orderId && reason.length < 5) fail(400, 'Give the reason for this request (at least 5 characters)');
  let lines = Array.isArray(body.lines) ? body.lines : [];
  // From the production BOM: one line per BOM line of this order.
  if (Array.isArray(body.material_ids) && body.material_ids.length) {
    try { require('./production-v2').bomGuard(orderId); } catch (e) { if (e.status) throw e; } // 12 Dec 2026: Super Admin may require an approved BOM
    const ids = body.material_ids.map(Number).filter(Boolean);
    const rows = db.prepare(`SELECT * FROM production_materials WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids);
    if (rows.length !== ids.length) fail(400, 'Some BOM lines were not found');
    if (rows.some((r) => r.order_id !== orderId)) fail(400, 'BOM lines must belong to the chosen order');
    const taken = new Set(db.prepare("SELECT l.production_material_id AS id FROM material_request_lines l JOIN material_requests m ON m.id = l.mr_id WHERE l.production_material_id IS NOT NULL AND l.status != 'rejected' AND m.status NOT IN ('rejected')").all().map((r) => r.id));
    const dup = rows.filter((r) => taken.has(r.id));
    if (dup.length) fail(409, `Already on a Material Request: ${dup.map((r) => r.description).join(', ')}`);
    lines = rows.map((r) => ({ part_id: r.part_id, item_code: r.item_code, description: r.description, qty: body.qty && body.qty[r.id] != null ? body.qty[r.id] : Math.ceil(num(r.qty) || 1), unit: r.unit, production_material_id: r.id }));
  }
  if (!lines.length) fail(400, 'Add at least one material');
  if (lines.length > 50) fail(400, 'Keep a Material Request to 50 lines');
  const clean = lines.map((l, i) => {
    const part = l.part_id ? db.prepare('SELECT id, sku, name, unit FROM spare_parts WHERE id = ?').get(String(l.part_id)) : null;
    if (l.part_id && !part) fail(400, `Line ${i + 1}: stock item not found`);
    const description = txt(l.description, 300) || (part ? part.name : '');
    if (description.length < 2) fail(400, `Line ${i + 1}: choose the material or enter its name`);
    return { part_id: part ? part.id : null, item_code: txt(l.item_code, 60) || (part ? part.sku : null), description, unit: txt(l.unit, 20) || (part ? part.unit : 'pcs'), qty: whole(l.qty, `Line ${i + 1} quantity`), production_material_id: l.production_material_id ? Number(l.production_material_id) : null, remarks: txt(l.remarks, 300) || null };
  });
  const now = Date.now();
  const id = db.nextSequentialId('material_requests', 'MR-');
  try {
    db.transaction(() => {
      db.prepare('INSERT INTO material_requests (id, department, order_id, stage, reason, remarks, priority, required_by, status, requested_by, requested_at, client_key, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(id, department, orderId, txt(body.stage, 80) || null, reason || null, txt(body.remarks, 1000) || null, priority, requiredBy, 'submitted', user.id, now, clientKey, user.id, now);
      const ins = db.prepare('INSERT INTO material_request_lines (mr_id, part_id, item_code, description, unit, qty_original, qty_requested, production_material_id, remarks) VALUES (?,?,?,?,?,?,?,?,?)');
      for (const l of clean) ins.run(id, l.part_id, l.item_code, l.description, l.unit, l.qty, l.qty, l.production_material_id, l.remarks);
    }).immediate();
  } catch (e) {
    if (clientKey && /UNIQUE/i.test(e.message)) { const dup = db.prepare('SELECT id FROM material_requests WHERE requested_by = ? AND client_key = ?').get(user.id, clientKey); if (dup) return { ...detail(user, dup.id), duplicate: true }; }
    throw e;
  }
  audit(user, 'material_request_created', id, { department, order_id: orderId, priority, required_by: requiredBy, lines: clean.map((l) => ({ part_id: l.part_id, description: l.description, qty: l.qty })) });
  notify(storesTeam(user.id), `new:${id}`, `New Material Request ${id}`, `${DEPARTMENTS[department]}${orderId ? ` · order ${orderId}` : ''}: ${clean.map((l) => `${l.description} × ${l.qty}`).slice(0, 3).join(', ')}${priority !== 'normal' ? ` (${priority})` : ''}`, order ? order.lead_id : null);
  return detail(user, id);
}

function openMr(user, id, opts = {}) {
  ensureSchema();
  const mr = getMr(id);
  if (!visible(mr, user)) fail(404, 'Material request not found');
  if (!opts.allowClosed && ['completed', 'rejected'].includes(mr.status)) fail(409, `This Material Request is already ${STATUS_LABEL[mr.status].toLowerCase()}`);
  return mr;
}
const lineOf = (mr, lineId) => { const l = db.prepare('SELECT * FROM material_request_lines WHERE id = ? AND mr_id = ?').get(Number(lineId), mr.id); if (!l) fail(404, 'Line not found on this Material Request'); return l; };
const leadOf = (mr) => { try { return mr.order_id ? (db.prepare('SELECT lead_id FROM orders WHERE id = ?').get(mr.order_id) || {}).lead_id : null; } catch (_) { return null; } };
function tellRequester(user, mr, key, title, message) { if (Number(mr.requested_by) !== Number(user.id)) notify([mr.requested_by], `${key}:${mr.id}`, title, message, leadOf(mr)); }

function review(user, id) {
  if (!mayStores(user)) fail(403, 'Only Stores reviews Material Requests');
  const mr = openMr(user, id);
  if (mr.status !== 'submitted') fail(409, `This request is already ${STATUS_LABEL[mr.status].toLowerCase()}`);
  db.transaction(() => {
    db.prepare("UPDATE material_requests SET status = 'under_review', reviewed_by = ?, reviewed_at = ?, updated_by = ?, updated_at = ? WHERE id = ?").run(user.id, Date.now(), user.id, Date.now(), mr.id);
    refresh(mr.id, user);
  }).immediate();
  audit(user, 'material_request_reviewing', mr.id, { previous_status: mr.status, new_status: 'under_review' });
  tellRequester(user, mr, 'review', `Material Request ${mr.id} under review`, 'Stores is checking stock for your request.');
  return detail(user, mr.id);
}

/**
 * Stores decision on one line:
 *  approve  - qty (default: what is still pending and not yet approved) is approved for issue and reserved. Limited to
 *             the available stock (stock minus quantities reserved for other requests).
 *  purchase - qty (default: the rest) is sent to Purchase; a purchase request is created and linked.
 *  reject   - the line is rejected (only before anything is issued); a reason is required.
 */
function decideLine(user, id, lineId, body = {}) {
  if (!mayStoresApprove(user)) fail(403, 'You cannot approve or reject Material Request lines');
  const mr = openMr(user, id);
  const decision = String(body.decision || '');
  if (!['approve', 'purchase', 'reject'].includes(decision)) fail(400, 'decision must be approve, purchase or reject');
  const note = txt(body.note, 500);
  let result = {};
  db.transaction(() => {
    const l = lineOf(mr, lineId);
    if (l.status === 'rejected') fail(409, 'This line is already rejected');
    if (l.status === 'issued') fail(409, 'This line is already fully issued');
    const before = { status: l.status, qty_approved: l.qty_approved, qty_purchase: l.qty_purchase };
    const openQty = Math.max(num(l.qty_requested) - num(l.qty_approved), 0); // not yet approved for issue
    if (decision === 'reject') {
      if (num(l.qty_issued) > 0) fail(409, 'Part of this line is already issued; request a quantity adjustment instead');
      if (note.length < 3) fail(400, 'Give the reason for rejecting this line');
      db.prepare("UPDATE material_request_lines SET status = 'rejected', qty_approved = 0, decision_note = ?, decided_by = ?, decided_at = ? WHERE id = ?").run(note, user.id, Date.now(), l.id);
      result = { action: 'material_line_rejected', details: { line_id: l.id, description: l.description, before, reason: note } };
    } else if (decision === 'approve') {
      const partId = txt(body.part_id, 40) || l.part_id;
      if (!partId) fail(400, 'Choose the stock item for this line before approving it');
      if (!db.prepare('SELECT 1 FROM spare_parts WHERE id = ?').get(partId)) fail(400, 'Stock item not found');
      if (l.part_id && partId !== l.part_id && num(l.qty_issued) > 0) fail(409, 'The stock item cannot change after issues have started');
      const qty = body.qty == null || body.qty === '' ? openQty : whole(body.qty, 'Approved quantity');
      if (qty <= 0) fail(409, 'Nothing left to approve on this line');
      if (qty > openQty) fail(400, `Only ${openQty} ${l.unit || ''} is still waiting for approval on this line`.replace(/\s+/g, ' '));
      const stock = inventory.stockOf(partId);
      if (qty > stock.available) fail(409, `Only ${stock.available} ${stock.unit || ''} is available (in stock ${stock.stock_qty}, reserved ${stock.reserved}). Approve less, or send the rest to Purchase.`.replace(/\s+/g, ' '), { available: stock.available });
      const purchaseLeft = Math.max(num(l.qty_purchase) - qty, 0); // stock received for a purchase reduces what is still on order
      db.prepare('UPDATE material_request_lines SET part_id = ?, item_code = COALESCE(item_code, ?), qty_approved = qty_approved + ?, qty_purchase = ?, decision_note = ?, decided_by = ?, decided_at = ? WHERE id = ?')
        .run(partId, stock.sku || null, qty, purchaseLeft, note || null, user.id, Date.now(), l.id);
      result = { action: 'material_line_approved', details: { line_id: l.id, description: l.description, part_id: partId, qty, before, available_before: stock.available } };
    } else {
      const openForPurchase = Math.max(openQty - num(l.qty_purchase), 0);
      const qty = body.qty == null || body.qty === '' ? openForPurchase : whole(body.qty, 'Purchase quantity');
      if (qty <= 0) fail(409, 'Nothing left to send to Purchase on this line');
      if (qty > openForPurchase) fail(400, `Only ${openForPurchase} is left to send to Purchase on this line`);
      const pr = require('./purchase-panel').createPr(user, {
        source: mr.department === 'service' ? 'service' : 'production', submit: true, needed_by: mr.required_by || undefined, mr_id: mr.id,
        reason: `Material Request ${mr.id}${mr.order_id ? ` (order ${mr.order_id})` : ''}: ${note || 'not enough stock'}`,
        lines: [{ part_id: l.part_id, item_code: l.item_code, description: l.description, qty, unit: l.unit, material_id: l.production_material_id || undefined, order_id: mr.order_id, notes: `MR ${mr.id} line ${l.id}` }],
      });
      db.prepare('UPDATE material_request_lines SET qty_purchase = qty_purchase + ?, pr_id = ?, decision_note = ?, decided_by = ?, decided_at = ? WHERE id = ?').run(qty, pr.id, note || null, user.id, Date.now(), l.id);
      result = { action: 'material_line_sent_to_purchase', details: { line_id: l.id, description: l.description, qty, pr_id: pr.id, before } };
    }
    if (!mr.reviewed_at) db.prepare('UPDATE material_requests SET reviewed_by = ?, reviewed_at = ? WHERE id = ?').run(user.id, Date.now(), mr.id);
    result.status = refresh(mr.id, user);
  }).immediate();
  audit(user, result.action, mr.id, { ...result.details, mr_status_before: mr.status, mr_status_after: result.status });
  const label = { material_line_approved: 'approved for issue', material_line_rejected: 'rejected', material_line_sent_to_purchase: 'sent to Purchase' }[result.action];
  tellRequester(user, mr, `line:${lineId}`, `Material Request ${mr.id}: ${result.details.description} ${label}`, `Status now: ${STATUS_LABEL[result.status]}.${note ? ` Note: ${note}` : ''}`);
  if (result.action === 'material_line_sent_to_purchase') notify(tierUsers(['production'], user.id).filter(() => mr.department === 'production'), `short:${mr.id}`, `Shortage on ${mr.id}`, `${result.details.description}: ${result.details.qty} sent to Purchase (${result.details.pr_id}).`, leadOf(mr));
  return detail(user, mr.id);
}

/** Issue approved stock against one line (full or partial). */
function issue(user, id, body = {}) {
  if (!mayStores(user)) fail(403, 'Only Stores issues material');
  const mr = openMr(user, id);
  const clientKey = txt(body.client_key, 80) || null;
  if (clientKey) { const dup = db.prepare('SELECT id FROM material_issues WHERE issued_by = ? AND client_key = ?').get(user.id, clientKey); if (dup) return { ...detail(user, mr.id), duplicate: true, issue_id: dup.id }; }
  const issueId = db.nextSequentialId('material_issues', 'ISS-');
  let res = {};
  try {
    db.transaction(() => {
      const l = lineOf(mr, body.line_id);
      if (l.status === 'rejected') fail(409, 'This line was rejected; nothing can be issued against it');
      const approvedLeft = Math.max(num(l.qty_approved) - num(l.qty_issued), 0);
      if (approvedLeft <= 0) fail(409, l.status === 'issued' ? 'This line is already fully issued' : 'Approve this line for issue first');
      const qty = body.qty == null || body.qty === '' ? approvedLeft : whole(body.qty, 'Issue quantity');
      if (qty > approvedLeft) fail(409, `Only ${approvedLeft} is approved and not yet issued on this line`);
      // Double-click guard (when the client sends no click key): the same issue by the same person in the last 5 seconds is returned, not repeated.
      const recent = db.prepare('SELECT id FROM material_issues WHERE line_id = ? AND issued_by = ? AND qty = ? AND created_at > ?').get(l.id, user.id, qty, Date.now() - 5000);
      if (recent && !body.repeat && !clientKey) { res = { duplicate: true, issue_id: recent.id }; return; } // a distinct click key is a deliberate new issue
      const after = inventory.postMovement(user, l.part_id, -qty, 'issue', { refType: 'material_issue', refId: issueId, notes: `${mr.id} line ${l.id}${mr.order_id ? ` · order ${mr.order_id}` : ''}`, location: txt(body.location, 80) || null });
      db.prepare('INSERT INTO material_issues (id, mr_id, line_id, part_id, qty, issued_by, received_by, location, remarks, client_key, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
        .run(issueId, mr.id, l.id, l.part_id, qty, user.id, txt(body.received_by, 120) || null, txt(body.location, 80) || null, txt(body.remarks, 500) || null, clientKey, Date.now());
      db.prepare('UPDATE material_request_lines SET qty_issued = qty_issued + ? WHERE id = ?').run(qty, l.id);
      res = { issue_id: issueId, qty, line: l, balance_after: after, status: refresh(mr.id, user), pending: Math.max(num(l.qty_requested) - num(l.qty_issued) - qty, 0) };
    }).immediate();
  } catch (e) {
    if (clientKey && /UNIQUE/i.test(e.message || '')) { const dup = db.prepare('SELECT id FROM material_issues WHERE issued_by = ? AND client_key = ?').get(user.id, clientKey); if (dup) return { ...detail(user, mr.id), duplicate: true, issue_id: dup.id }; }
    throw e;
  }
  if (res.duplicate) return { ...detail(user, mr.id), duplicate: true, issue_id: res.issue_id };
  audit(user, 'material_issued', mr.id, { issue_id: res.issue_id, line_id: res.line.id, part_id: res.line.part_id, description: res.line.description, qty: res.qty, issued_before: res.line.qty_issued, issued_after: num(res.line.qty_issued) + res.qty, pending_after: res.pending, stock_after: res.balance_after, received_by: txt(body.received_by, 120) || null, mr_status_before: mr.status, mr_status_after: res.status });
  tellRequester(user, mr, `issue:${res.issue_id}`, `Material issued on ${mr.id}`, `${res.line.description}: ${res.qty} issued${res.pending ? `, ${res.pending} still pending` : ''}. Status: ${STATUS_LABEL[res.status]}.`);
  return { ...detail(user, mr.id), issue_id: res.issue_id };
}

/** Return issued material (Production / requester or Stores). Stock is NOT changed until Stores inspects it. */
function createReturn(user, id, body = {}) {
  const mr = openMr(user, id, { allowClosed: true });
  const can = actionsFor(mr, user, linesOf(mr.id));
  if (!can.return) fail(403, 'You cannot return material on this request');
  const iss = db.prepare('SELECT * FROM material_issues WHERE id = ? AND mr_id = ?').get(txt(body.issue_id, 40), mr.id);
  if (!iss) fail(404, 'Choose the issue this material came from');
  const condition = CONDITIONS.includes(body.condition) ? body.condition : 'good';
  const qty = whole(body.qty, 'Return quantity');
  const retId = db.nextSequentialId('material_returns', 'RET-');
  db.transaction(() => {
    const already = num(db.prepare("SELECT SUM(qty) AS q FROM material_returns WHERE issue_id = ? AND inspection != 'cancelled'").get(iss.id).q);
    if (qty > iss.qty - already) fail(409, `Only ${iss.qty - already} of this issue can still be returned`);
    db.prepare('INSERT INTO material_returns (id, issue_id, mr_id, line_id, part_id, qty, condition, remarks, returned_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(retId, iss.id, mr.id, iss.line_id, iss.part_id, qty, condition, txt(body.remarks, 500) || null, user.id, Date.now());
  }).immediate();
  audit(user, 'material_return_recorded', mr.id, { return_id: retId, issue_id: iss.id, part_id: iss.part_id, qty, condition, remarks: txt(body.remarks, 500) || null });
  notify(storesTeam(user.id), `return:${retId}`, `Material returned on ${mr.id}`, `${qty} returned (${condition}). Inspect it before it goes back to stock.`, leadOf(mr));
  return { ...detail(user, mr.id), return_id: retId };
}

/** Stores inspects a return: only the accepted quantity goes back to stock. */
function inspectReturn(user, returnId, body = {}) {
  if (!mayStores(user)) fail(403, 'Only Stores inspects returned material');
  ensureSchema();
  let out = {};
  db.transaction(() => {
    const r = db.prepare('SELECT * FROM material_returns WHERE id = ?').get(txt(returnId, 40));
    if (!r) fail(404, 'Return not found');
    if (r.inspection !== 'pending') fail(409, 'This return has already been inspected');
    const accepted = whole(body.qty_accepted == null ? (r.condition === 'good' ? r.qty : 0) : body.qty_accepted, 'Accepted quantity', true);
    if (accepted > r.qty) fail(400, `At most ${r.qty} can be accepted`);
    const note = txt(body.note, 500);
    if (accepted < r.qty && note.length < 3) fail(400, 'Say why part of the return was not accepted');
    const inspection = accepted === r.qty ? 'accepted' : accepted === 0 ? 'rejected' : 'partly_accepted';
    let after = null;
    if (accepted > 0) after = inventory.postMovement(user, r.part_id, accepted, 'return', { refType: 'material_return', refId: r.id, notes: `Return ${r.id} on ${r.mr_id}${note ? `: ${note}` : ''}` });
    db.prepare('UPDATE material_returns SET inspection = ?, qty_accepted = ?, inspected_by = ?, inspected_at = ?, inspection_note = ? WHERE id = ?').run(inspection, accepted, user.id, Date.now(), note || null, r.id);
    if (accepted > 0) db.prepare('UPDATE material_request_lines SET qty_returned = qty_returned + ? WHERE id = ?').run(accepted, r.line_id);
    out = { r, accepted, inspection, after, note };
  }).immediate();
  const mr = getMr(out.r.mr_id);
  audit(user, 'material_return_inspected', mr.id, { return_id: out.r.id, part_id: out.r.part_id, returned: out.r.qty, accepted: out.accepted, not_accepted: out.r.qty - out.accepted, inspection: out.inspection, stock_after: out.after, note: out.note || null });
  tellRequester(user, mr, `ret:${out.r.id}`, `Return ${out.r.id} inspected`, `${out.accepted} of ${out.r.qty} accepted back into stock.`);
  return { ...detail(user, mr.id), return_id: out.r.id };
}

/** Request a change of the requested quantity (reason required). Applied only when a second approver approves it. */
function requestAdjustment(user, id, body = {}) {
  const mr = openMr(user, id);
  const can = actionsFor(mr, user, linesOf(mr.id));
  if (!can.adjust) fail(403, 'You cannot adjust this request');
  const l = lineOf(mr, body.line_id);
  if (l.status === 'rejected') fail(409, 'This line is rejected');
  const newQty = whole(body.new_qty, 'New quantity');
  if (newQty === num(l.qty_requested)) fail(400, 'The new quantity is the same as the current one');
  if (newQty < num(l.qty_issued)) fail(409, `${l.qty_issued} is already issued; the quantity cannot go below that`);
  const reason = txt(body.reason, 500);
  if (reason.length < 5) fail(400, 'Give the reason for the change (at least 5 characters)');
  if (db.prepare("SELECT 1 FROM material_request_adjustments WHERE line_id = ? AND status = 'pending'").get(l.id)) fail(409, 'A change for this line is already waiting for approval');
  const r = db.prepare('INSERT INTO material_request_adjustments (mr_id, line_id, old_qty, new_qty, reason, requested_by, requested_at) VALUES (?,?,?,?,?,?,?)').run(mr.id, l.id, l.qty_requested, newQty, reason, user.id, Date.now());
  audit(user, 'material_qty_change_requested', mr.id, { adjustment_id: r.lastInsertRowid, line_id: l.id, description: l.description, old_qty: l.qty_requested, new_qty: newQty, reason });
  const approvers = db.prepare("SELECT * FROM users WHERE is_active = 1 AND (tier IN ('purchase_stores','super_admin') OR role = 'admin')").all().filter((u) => Number(u.id) !== Number(user.id) && mayStoresApprove(u)).map((u) => u.id);
  notify(approvers, `adj:${r.lastInsertRowid}`, `Quantity change to approve on ${mr.id}`, `${l.description}: ${l.qty_requested} → ${newQty}. Reason: ${reason}`, leadOf(mr));
  return detail(user, mr.id);
}
function decideAdjustment(user, adjId, body = {}) {
  if (!mayStoresApprove(user)) fail(403, 'You cannot approve quantity changes');
  ensureSchema();
  const status = body.decision === 'approve' ? 'approved' : body.decision === 'reject' ? 'rejected' : null;
  if (!status) fail(400, 'decision must be approve or reject');
  const note = txt(body.note, 500);
  let a; let mr;
  db.transaction(() => {
    a = db.prepare('SELECT * FROM material_request_adjustments WHERE id = ?').get(Number(adjId));
    if (!a) fail(404, 'Quantity change not found');
    if (a.status !== 'pending') fail(409, `This change is already ${a.status}`);
    if (Number(a.requested_by) === Number(user.id)) fail(403, 'You cannot approve your own quantity change');
    mr = getMr(a.mr_id);
    if (['completed', 'rejected'].includes(mr.status)) fail(409, `This Material Request is already ${STATUS_LABEL[mr.status].toLowerCase()}`);
    if (status === 'rejected' && note.length < 3) fail(400, 'Give the reason for rejecting the change');
    if (status === 'approved') {
      const l = db.prepare('SELECT * FROM material_request_lines WHERE id = ?').get(a.line_id);
      if (num(l.qty_requested) !== num(a.old_qty)) fail(409, 'The line changed after this request; ask for a new change');
      if (a.new_qty < num(l.qty_issued)) fail(409, `${l.qty_issued} is already issued; the quantity cannot go below that`);
      // Approved-but-unissued quantity above the new total is released (no longer reserved).
      const approved = Math.min(num(l.qty_approved), a.new_qty);
      db.prepare('UPDATE material_request_lines SET qty_requested = ?, qty_approved = ?, qty_purchase = MIN(qty_purchase, ?) WHERE id = ?').run(a.new_qty, approved, Math.max(a.new_qty - approved, 0), l.id);
    }
    db.prepare('UPDATE material_request_adjustments SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?').run(status, user.id, Date.now(), note || null, a.id);
    refresh(mr.id, user);
  }).immediate();
  audit(user, `material_qty_change_${status}`, mr.id, { adjustment_id: a.id, line_id: a.line_id, old_qty: a.old_qty, new_qty: a.new_qty, reason: a.reason, note: note || null });
  notify([a.requested_by], `adjd:${a.id}`, `Quantity change ${status} on ${mr.id}`, `${a.old_qty} → ${a.new_qty}${note ? `. ${note}` : ''}`, leadOf(mr));
  return detail(user, mr.id);
}

function rejectMr(user, id, body = {}) {
  if (!mayStoresApprove(user)) fail(403, 'You cannot reject Material Requests');
  const mr = openMr(user, id);
  const reason = txt(body.reason, 500);
  if (reason.length < 5) fail(400, 'Give the reason for rejecting this request (at least 5 characters)');
  db.transaction(() => {
    if (linesOf(mr.id).some((l) => num(l.qty_issued) > 0)) fail(409, 'Material has already been issued on this request; reject the remaining lines instead');
    db.prepare("UPDATE material_request_lines SET status = 'rejected', qty_approved = 0, decision_note = COALESCE(decision_note, ?), decided_by = ?, decided_at = ? WHERE mr_id = ? AND status != 'rejected'").run(reason, user.id, Date.now(), mr.id);
    db.prepare("UPDATE material_requests SET status = 'rejected', rejected_reason = ?, reviewed_by = COALESCE(reviewed_by, ?), reviewed_at = COALESCE(reviewed_at, ?), updated_by = ?, updated_at = ? WHERE id = ?").run(reason, user.id, Date.now(), user.id, Date.now(), mr.id);
  }).immediate();
  audit(user, 'material_request_rejected', mr.id, { previous_status: mr.status, new_status: 'rejected', reason });
  tellRequester(user, mr, 'rej', `Material Request ${mr.id} rejected`, reason);
  return detail(user, mr.id);
}

function complete(user, id, body = {}) {
  const mr = openMr(user, id);
  const can = actionsFor(mr, user, linesOf(mr.id));
  if (!can.complete) fail(mr.status === 'issued' ? 403 : 409, mr.status === 'issued' ? 'You cannot close this request' : 'A request is completed only after everything on it is issued');
  db.prepare("UPDATE material_requests SET status = 'completed', completed_by = ?, completed_at = ?, updated_by = ?, updated_at = ? WHERE id = ?").run(user.id, Date.now(), user.id, Date.now(), mr.id);
  audit(user, 'material_request_completed', mr.id, { previous_status: mr.status, new_status: 'completed', note: txt(body.note, 300) || null });
  return detail(user, mr.id);
}

/** Counts for the dashboards (no prices). */
function summary(user) {
  guardView(user);
  const rows = db.prepare('SELECT * FROM material_requests').all().filter((r) => visible(r, user));
  const c = (fn) => rows.filter(fn).length;
  const pendingReturns = num(db.prepare("SELECT COUNT(*) AS n FROM material_returns WHERE inspection = 'pending'").get().n);
  const pendingAdj = num(db.prepare("SELECT COUNT(*) AS n FROM material_request_adjustments WHERE status = 'pending'").get().n);
  return {
    total: rows.length,
    awaiting_review: c((r) => ['submitted', 'under_review'].includes(r.status)),
    approved: c((r) => r.status === 'available'),
    partially_issued: c((r) => r.status === 'partially_issued'),
    purchase_required: c((r) => r.status === 'purchase_required'),
    issues_pending: c((r) => ['available', 'partially_issued'].includes(r.status)),
    overdue: c((r) => r.required_by && r.required_by < Date.now() && !['issued', 'completed', 'rejected'].includes(r.status)),
    returns_to_inspect: mayStores(user) ? pendingReturns : undefined,
    adjustments_to_approve: mayStoresApprove(user) ? pendingAdj : undefined,
  };
}

module.exports = {
  ensureSchema, list, detail, options, summary, create, review, decideLine, issue, createReturn, inspectReturn,
  requestAdjustment, decideAdjustment, rejectMr, complete, refresh,
  STATUSES, STATUS_LABEL, LINE_STATUSES, mayStores, mayStoresApprove, mayRaise,
};
