'use strict';

/**
 * Purchase / Stores panel (spec 2.13 Purchase / Stores / Spare Parts Team, 24 Oct 2026).
 *
 *  Requirements   BOM lines from Production that are short or still required (production_materials), parts at or below
 *                 their reorder level (spare_parts), and spare-part requests from service (spare_part_requests).
 *  Purchase requests (PR)  raised from those, or by hand; submitted, then approved by someone else.
 *  Purchase orders (PO)    drafted from an approved PR with a vendor, an expected date and (optional) supplier prices;
 *                 approved by someone other than its creator, then marked sent to the supplier.
 *  Goods receipt  received / accepted quantities against a sent PO; accepted quantities go into stock with a movement;
 *                 rejected quantities go back to the supplier and stay due on the PO until a replacement is accepted.
 *  Stock          item master (item codes, stock, reorder level), movements ledger, adjustments with a reason, and
 *                 issues against approved jobs (a production BOM line of a job in production) or an approved spare request.
 *  Vendors        vendor master.
 *
 * Restrictions (spec 2.13): nobody approves their own PR or PO (approver needs the Purchase & inventory approve right);
 * customer selling prices are never read or changed (spare_parts.unit_price is untouched); no order value, payment or
 * other customer financial record is returned. Supplier prices are returned only to Purchase / Stores and Super Admin.
 * Every change is audited; approvals, sending, receipts and shortages are notified.
 */

const db = require('../db');

const DAY = 86400000;
const PANEL_TIERS = ['purchase_stores', 'super_admin'];
const PRICE_TIERS = ['purchase_stores', 'super_admin'];
const PR_SOURCES = { production: 'Production shortage', reorder: 'Low stock', service: 'Service spare request', manual: 'Other' };
const OPEN_PO = ['approved', 'sent', 'partly_received'];
const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const txt = (v, max = 1000) => String(v == null ? '' : v).trim().slice(0, max);
const perm = (user, right) => { try { return require('./rbac-discount-engine').checkModulePermission(user, 'purchase_inventory', right); } catch (_) { return false; } };
const mayUse = (user) => !!user && (PANEL_TIERS.includes(user.tier) || user.role === 'admin');
const mayEdit = (user) => mayUse(user) && (perm(user, 'E') || perm(user, 'C') || user.role === 'admin');
// Final approval: Super Admin only under the company approval policy (services/approval-policy.js, 10 Nov 2026).
const mayApprove = (user) => require('./approval-policy').mayDecide(user, !!user && (perm(user, 'A') || user.role === 'admin'));
// 25 Nov 2026 (Super Admin rule, Setup → Operations rules): a Purchase user with the approve right may also approve a PO
// whose priced value is within the limit. 0 = off. A PO with any unpriced line always goes to the Super Admin.
function poValue(poId) {
  const lines = db.prepare('SELECT qty, unit_price FROM purchase_order_lines WHERE po_id = ?').all(poId);
  if (!lines.length || lines.some((l) => !(num(l.unit_price) > 0))) return null;
  return Math.round(lines.reduce((s, l) => s + num(l.unit_price) * num(l.qty), 0) * 100) / 100;
}
function poLimit() { try { return require('./ops-rules').getRules().purchase_po_limit; } catch (_) { return 0; } }
const mayApprovePo = (user, poId) => {
  if (mayApprove(user)) return true;
  const limit = poLimit(); if (!(limit > 0) || !user || user.tier !== 'purchase_stores' || !perm(user, 'A')) return false;
  const v = poValue(poId); return v !== null && v <= limit;
};
const mayPrice = (user) => !!user && (PRICE_TIERS.includes(user.tier) || user.role === 'admin');
const sp = () => require('./stores-plan');
const audit = (user, action, type, id, details) => { try { require('../routes/audit-log').audit(user.id, action, type, id, details); } catch (_) { /* never blocks */ } };
const dateMs = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const ms = /^\d+$/.test(String(v)) ? Number(v) : new Date(String(v)).getTime();
  return Number.isFinite(ms) ? ms : NaN;
};
const posQty = (v, label) => { const q = Number(v); if (!Number.isFinite(q) || q <= 0 || q > 1e7) fail(400, `${label} must be a positive number`); return Math.round(q * 1000) / 1000; };

let schemaReady = false;
function ensureSchema() {
  if (schemaReady) return;
  require('./production-panel').ensureSchema();
  db.exec(`
    CREATE TABLE IF NOT EXISTS vendors (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, contact_person TEXT, phone TEXT, email TEXT, gstin TEXT, address TEXT, city TEXT, state TEXT,
      categories TEXT, lead_time_days INTEGER, status TEXT NOT NULL DEFAULT 'active', notes TEXT, created_by INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER);
    CREATE TABLE IF NOT EXISTS stock_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT, part_id TEXT NOT NULL, type TEXT NOT NULL, qty REAL NOT NULL, balance_after REAL NOT NULL,
      ref_type TEXT, ref_id TEXT, notes TEXT, created_by INTEGER, created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_stock_movements_part ON stock_movements(part_id, created_at);
    CREATE TABLE IF NOT EXISTS purchase_requests (
      id TEXT PRIMARY KEY, status TEXT NOT NULL DEFAULT 'draft', source TEXT NOT NULL DEFAULT 'manual', order_id TEXT, needed_by INTEGER, reason TEXT,
      requested_by INTEGER NOT NULL, requested_at INTEGER NOT NULL, submitted_at INTEGER, decided_by INTEGER, decided_at INTEGER, decision_note TEXT, updated_at INTEGER);
    CREATE TABLE IF NOT EXISTS purchase_request_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT, pr_id TEXT NOT NULL, part_id TEXT, item_code TEXT, description TEXT NOT NULL, qty REAL NOT NULL, unit TEXT,
      material_id INTEGER, spare_request_id TEXT, notes TEXT);
    CREATE INDEX IF NOT EXISTS idx_pr_lines_pr ON purchase_request_lines(pr_id);
    CREATE TABLE IF NOT EXISTS purchase_orders (
      id TEXT PRIMARY KEY, pr_id TEXT, vendor_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft', expected_date INTEGER, notes TEXT,
      created_by INTEGER NOT NULL, created_at INTEGER NOT NULL, submitted_at INTEGER, decided_by INTEGER, decided_at INTEGER, decision_note TEXT,
      sent_at INTEGER, sent_by INTEGER, updated_at INTEGER);
    CREATE TABLE IF NOT EXISTS purchase_order_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT, po_id TEXT NOT NULL, pr_line_id INTEGER, part_id TEXT, item_code TEXT, description TEXT NOT NULL,
      qty REAL NOT NULL, unit TEXT, unit_price REAL, received_qty REAL NOT NULL DEFAULT 0, accepted_qty REAL NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS idx_po_lines_po ON purchase_order_lines(po_id);
    CREATE TABLE IF NOT EXISTS goods_receipts (
      id TEXT PRIMARY KEY, po_id TEXT NOT NULL, reference TEXT, notes TEXT, received_by INTEGER, received_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS goods_receipt_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT, grn_id TEXT NOT NULL, po_line_id INTEGER NOT NULL, received REAL NOT NULL, accepted REAL NOT NULL, rejected REAL NOT NULL DEFAULT 0, remarks TEXT);
  `);
  schemaReady = true;
  try { sp().ensureSchema(); } catch (_) { /* stores-plan adds its columns on first use */ }
}

const names = () => new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [u.id, u.name]));
const nextId = (table, prefix) => db.nextSequentialId(table, prefix);
function guard(user) { ensureSchema(); if (!mayUse(user)) fail(403, 'The Purchase / Stores panel is for the Purchase and Stores team'); }
function guardEdit(user) { guard(user); if (!mayEdit(user)) fail(403, 'You can view purchasing but not change it'); }
function tierUsers(tiers, except) { return db.prepare(`SELECT id FROM users WHERE is_active = 1 AND tier IN (${tiers.map(() => '?').join(',')})`).all(...tiers).map((u) => u.id).filter((x) => Number(x) !== Number(except)); }
function approvers(except) { return db.prepare("SELECT * FROM users WHERE is_active = 1 AND (tier IN ('purchase_stores','super_admin') OR role = 'admin')").all().filter((u) => Number(u.id) !== Number(except) && mayApprove(u)).map((u) => u.id); }
function notify(userIds, key, title, message, leadId) {
  const { insertNotification } = require('../routes/notifications');
  const now = Date.now(); let n = 0;
  for (const uid of new Set([...userIds].map(Number).filter(Boolean))) {
    try { if (insertNotification('order_event', 0, { entity_id: `purchase:${key}:${uid}:${now}`, lead_id: leadId || null, user_id: uid, due_at: null, title, message })) n++; } catch (_) { /* never block */ }
  }
  return n;
}

/* ------------------------------------------------------------------ read model */

function requirementsData() {
  const bom = db.prepare(`SELECT m.*, o.item AS machine, o.stage AS order_stage, l.company, l.name AS lead_name
    FROM production_materials m JOIN orders o ON o.id = m.order_id LEFT JOIN leads l ON l.id = o.lead_id
    WHERE m.status IN ('required','short','ordered') AND o.confirmation_status = 'confirmed' AND COALESCE(o.dispatch_status,'pending') != 'dispatched'
    ORDER BY (m.status = 'short') DESC, COALESCE(m.needed_by, 9e15), m.id`).all();
  const onPr = new Map(db.prepare(`SELECT pl.material_id, p.id, p.status FROM purchase_request_lines pl JOIN purchase_requests p ON p.id = pl.pr_id
    WHERE pl.material_id IS NOT NULL AND p.status NOT IN ('rejected','cancelled')`).all().map((r) => [r.material_id, { id: r.id, status: r.status }]));
  const onOrder = new Map(db.prepare(`SELECT part_id, SUM(qty - accepted_qty) AS q FROM purchase_order_lines pl JOIN purchase_orders p ON p.id = pl.po_id
    WHERE p.status IN ('draft','submitted','approved','sent','partly_received') AND part_id IS NOT NULL GROUP BY part_id`).all().map((r) => [r.part_id, num(r.q)]));
  const low = db.prepare('SELECT id, name, sku, unit, stock_qty, reorder_level FROM spare_parts WHERE reorder_level > 0 AND stock_qty <= reorder_level ORDER BY (stock_qty * 1.0 / reorder_level), name').all()
    .map((p) => ({ ...p, on_order: onOrder.get(p.id) || 0 }));
  const spares = db.prepare(`SELECT r.id, r.part_id, r.qty, r.status, r.notes, r.created_at, r.requested_by, r.service_complaint_id, r.machine_id, r.order_id, p.name AS part_name, p.sku, p.unit, p.stock_qty,
      (SELECT COALESCE(l.company, l.name) FROM orders o LEFT JOIN leads l ON l.id = o.lead_id WHERE o.id = r.order_id) AS customer
    FROM spare_part_requests r LEFT JOIN spare_parts p ON p.id = r.part_id WHERE r.status IN ('pending','approved') ORDER BY (r.status = 'approved') DESC, r.created_at`).all();
  const nm = names();
  return {
    bom: bom.map((m) => ({ id: m.id, order_id: m.order_id, customer: m.company || m.lead_name || m.order_id, machine: m.machine, order_stage: m.order_stage, item_code: m.item_code, description: m.description, qty: m.qty, unit: m.unit, status: m.status, needed_by: m.needed_by, notes: m.notes, part_id: m.part_id, pr: onPr.get(m.id) || null })),
    low_stock: low,
    spare_requests: spares.map((r) => ({ id: r.id, part_id: r.part_id, part_name: r.part_name, sku: r.sku, unit: r.unit, qty: r.qty, status: r.status, notes: r.notes, created_at: r.created_at, requested_by: nm.get(r.requested_by) || null, ticket: r.service_complaint_id || null, machine_id: r.machine_id || null, order_id: r.order_id || null, customer: r.customer || null, in_stock: num(r.stock_qty), can_issue: r.status === 'approved' && num(r.stock_qty) >= num(r.qty) })),
  };
}

function prRows(user, status) {
  const nm = names();
  let rows = db.prepare('SELECT * FROM purchase_requests ORDER BY requested_at DESC').all();
  if (status && status !== 'all') rows = rows.filter((r) => (status === 'open' ? ['draft', 'submitted', 'approved'].includes(r.status) : r.status === status));
  const lines = db.prepare('SELECT * FROM purchase_request_lines WHERE pr_id = ? ORDER BY id');
  const po = db.prepare("SELECT id, status FROM purchase_orders WHERE pr_id = ? AND status != 'cancelled' ORDER BY created_at DESC LIMIT 1");
  return rows.map((r) => ({
    ...r, source_label: PR_SOURCES[r.source] || r.source, requested_by_id: r.requested_by, requested_by: nm.get(r.requested_by) || null, decided_by: nm.get(r.decided_by) || null,
    lines: lines.all(r.id).map((l) => { const o = { ...l }; if (!mayPrice(user)) delete o.est_price; return o; }), po: po.get(r.id) || null,
    can_decide: r.status === 'submitted' && mayApprove(user) && (Number(r.requested_by) !== Number(user.id) || sp().selfOk(user)),
  }));
}

function poRows(user, status) {
  const nm = names(); const now = Date.now(); const price = mayPrice(user);
  let rows = db.prepare('SELECT p.*, v.name AS vendor_name, v.phone AS vendor_phone FROM purchase_orders p LEFT JOIN vendors v ON v.id = p.vendor_id ORDER BY p.created_at DESC').all();
  const lineQ = db.prepare('SELECT * FROM purchase_order_lines WHERE po_id = ? ORDER BY id');
  const grnQ = db.prepare('SELECT * FROM goods_receipts WHERE po_id = ? ORDER BY received_at DESC');
  rows = rows.map((p) => {
    const lines = lineQ.all(p.id).map((l) => { const out = { ...l, pending: Math.max(0, num(l.qty) - num(l.accepted_qty)) }; if (!price) { delete out.unit_price; delete out.tax_pct; } return out; });
    if (!sp().mayFin(user, 'V')) delete p.payment_terms;
    const late = OPEN_PO.includes(p.status) && p.status !== 'approved' && p.expected_date && p.expected_date < now;
    return {
      ...p, created_by_id: p.created_by, created_by: nm.get(p.created_by) || null, decided_by: nm.get(p.decided_by) || null, lines, late: !!late,
      value: price ? Math.round(lines.reduce((s, l) => s + (l.unit_price ? num(l.unit_price) * num(l.qty) : 0), 0) * 100) / 100 : undefined,
      value_with_tax: price ? Math.round(lines.reduce((s, l) => s + (l.unit_price ? num(l.unit_price) * num(l.qty) * (1 + num(l.tax_pct) / 100) : 0), 0) * 100) / 100 : undefined,
      receipts: grnQ.all(p.id).map((g) => { const o = { ...g, received_by: nm.get(g.received_by) || null, lines: db.prepare('SELECT * FROM goods_receipt_lines WHERE grn_id = ? ORDER BY id').all(g.id) }; if (!sp().mayFin(user, 'V')) { delete o.bill_amount; } return o; }),
      documents: sp().docsOf('po', p.id),
      can_decide: p.status === 'submitted' && mayApprovePo(user, p.id) && (Number(p.created_by) !== Number(user.id) || sp().selfOk(user)),
    };
  });
  if (status === 'late') return rows.filter((p) => p.late);
  if (status === 'open') return rows.filter((p) => ['draft', 'submitted', ...OPEN_PO].includes(p.status));
  if (status && status !== 'all') return rows.filter((p) => p.status === status);
  return rows;
}

function summary(user) {
  guard(user);
  const req = requirementsData();
  const prs = prRows(user, 'all'); const pos = poRows(user, 'all');
  const receivedLines = db.prepare(`SELECT COUNT(*) AS n FROM production_materials m JOIN orders o ON o.id = m.order_id WHERE m.status = 'received' AND o.stage = 'Production & Dispatch' AND COALESCE(o.dispatch_status,'pending') != 'dispatched'`).get().n;
  return {
    kpis: {
      shortages: req.bom.filter((m) => m.status !== 'ordered' && !m.pr).length,
      low_stock: req.low_stock.length,
      to_issue: req.spare_requests.filter((r) => r.status === 'approved').length + receivedLines,
      prs_to_approve: prs.filter((r) => r.can_decide).length,
      pos_to_approve: pos.filter((p) => p.can_decide).length,
      // 25 Nov 2026 (Purchase review): only the Super Admin approves (approval-policy.js), so for Purchase staff the two
      // "to approve" tiles were always 0. These counts let the tiles show what is waiting with the approver instead.
      prs_waiting: prs.filter((r) => r.status === 'submitted').length,
      pos_waiting: pos.filter((p) => p.status === 'submitted').length,
      open_pos: pos.filter((p) => OPEN_PO.includes(p.status)).length,
      late: pos.filter((p) => p.late).length,
      vendors: db.prepare("SELECT COUNT(*) AS n FROM vendors WHERE status = 'active'").get().n,
    },
    can_edit: mayEdit(user), can_approve: mayApprove(user), can_see_prices: mayPrice(user), sources: PR_SOURCES,
  };
}
function requirements(user) { guard(user); return requirementsData(); }
function requests(user, q = {}) { guard(user); return { items: prRows(user, q.status || 'open'), can_approve: mayApprove(user) }; }
function orders(user, q = {}) { guard(user); return { items: poRows(user, q.status || 'open'), can_approve: mayApprove(user), can_see_prices: mayPrice(user), vendors: db.prepare("SELECT id, name FROM vendors WHERE status = 'active' ORDER BY name").all() }; }

function stock(user, q = {}) {
  guard(user);
  const s = txt(q.search, 80).toLowerCase();
  const onOrder = new Map(db.prepare(`SELECT part_id, SUM(qty - accepted_qty) AS q FROM purchase_order_lines pl JOIN purchase_orders p ON p.id = pl.po_id
    WHERE p.status IN ('approved','sent','partly_received') AND part_id IS NOT NULL GROUP BY part_id`).all().map((r) => [r.part_id, num(r.q)]));
  const lastMove = new Map(db.prepare('SELECT part_id, MAX(created_at) AS at FROM stock_movements GROUP BY part_id').all().map((r) => [r.part_id, r.at]));
  const reserved = require('./inventory').reservedMap();
  const items = db.prepare('SELECT id, name, sku, unit, stock_qty, reorder_level, min_level, max_level, category, location, machine_compat, vendor_id, item_kind, created_at FROM spare_parts ORDER BY name').all()
    .filter((p) => !s || [p.id, p.name, p.sku, p.category, p.machine_compat].filter(Boolean).join(' ').toLowerCase().includes(s))
    .filter((p) => !q.category || String(p.category || '').toLowerCase() === String(q.category).toLowerCase())
    .filter((p) => !q.location || String(p.location || '').toLowerCase() === String(q.location).toLowerCase())
    .map((p) => ({ ...p, reserved: reserved.get(p.id) || 0, available: Math.max(p.stock_qty - (reserved.get(p.id) || 0), 0), low: p.reorder_level > 0 && p.stock_qty <= p.reorder_level, out: p.stock_qty <= 0, on_order: onOrder.get(p.id) || 0, last_movement: lastMove.get(p.id) || null }));
  const jobs = db.prepare(`SELECT m.id, m.order_id, m.description, m.item_code, m.qty, m.unit, m.status, m.part_id, l.company, l.name AS lead_name
    FROM production_materials m JOIN orders o ON o.id = m.order_id LEFT JOIN leads l ON l.id = o.lead_id
    WHERE m.status IN ('received','available','ordered','required','short') AND o.stage = 'Production & Dispatch' AND COALESCE(o.dispatch_status,'pending') != 'dispatched' ORDER BY m.order_id, m.id`).all()
    .map((m) => ({ ...m, customer: m.company || m.lead_name || m.order_id }));
  return { items, issue_lines: jobs, locations: sp().rules().locations, vendors: db.prepare('SELECT id, name FROM vendors ORDER BY name').all() };
}
function movements(user, partId) {
  guard(user);
  const part = db.prepare('SELECT id, name, sku, unit, stock_qty, reorder_level, min_level, max_level, category, location, machine_compat, vendor_id, item_kind FROM spare_parts WHERE id = ?').get(String(partId || ''));
  if (!part) fail(404, 'Item not found');
  const nm = names();
  part.reserved = require('./inventory').reservedOf(part.id); part.available = Math.max(part.stock_qty - part.reserved, 0);
  return { part, locations: sp().locationBalances(part.id), movements: db.prepare('SELECT * FROM stock_movements WHERE part_id = ? ORDER BY created_at DESC, id DESC LIMIT 100').all(part.id).map((m) => ({ ...m, created_by: nm.get(m.created_by) || null })) };
}
function vendors(user) { guard(user); return { items: db.prepare('SELECT * FROM vendors ORDER BY (status = \'active\') DESC, name').all().map((v) => sp().stripVendor(v, user)), can_see_financials: sp().mayFin(user, 'V'), can_edit_financials: sp().mayFin(user, 'E') }; }

/* ------------------------------------------------------------------ stock writes */

// 3 Dec 2026: every stock change goes through the shared inventory service (one ledger for Production and Stores).
function move(user, partId, delta, type, refType, refId, notes) {
  const t = type === 'receipt' ? 'grn' : type;
  return require('./inventory').postMovement(user, partId, delta, t, { refType, refId, notes });
}
// spare_parts.stock_qty is an INTEGER column: whole units only.
const wholeQty = (v, label) => { const q = Number(v); if (!Number.isSafeInteger(q) || q <= 0) fail(400, `${label} must be a whole number above zero`); return q; };

// 3 Dec 2026 (spec 2.13): material master fields shared by Production and Stores.
function masterFields(body) {
  const out = {};
  if (body.category !== undefined) out.category = txt(body.category, 60) || null;
  if (body.location !== undefined) out.location = body.location === '' || body.location === null ? null : sp().checkLocation(body.location, null);
  if (body.machine_compat !== undefined) out.machine_compat = txt(body.machine_compat, 300) || null;
  for (const k of ['min_level', 'max_level']) if (body[k] !== undefined) { if (body[k] === '' || body[k] === null) out[k] = null; else { const v = Number(body[k]); if (!Number.isSafeInteger(v) || v < 0) fail(400, `${k === 'min_level' ? 'Minimum' : 'Maximum'} level must be a whole number`); out[k] = v; } }
  if (out.min_level != null && out.max_level != null && out.max_level < out.min_level) fail(400, 'Maximum level cannot be below the minimum level');
  if (body.vendor_id !== undefined) { const v = txt(body.vendor_id, 40); if (v && !db.prepare('SELECT 1 FROM vendors WHERE id = ?').get(v)) fail(400, 'Supplier not found'); out.vendor_id = v || null; }
  if (body.item_kind !== undefined) { if (!['material', 'spare', 'both'].includes(body.item_kind)) fail(400, 'Kind must be material, spare or both'); out.item_kind = body.item_kind; }
  return out;
}
function addItem(user, body = {}) {
  guardEdit(user);
  const name = txt(body.name, 180); const sku = txt(body.sku, 60);
  if (name.length < 2) fail(400, 'Enter the item name');
  if (!sku) fail(400, 'Enter the item code');
  if (db.prepare('SELECT id FROM spare_parts WHERE LOWER(sku) = LOWER(?)').get(sku)) fail(409, `Item code ${sku} already exists`);
  const reorder = body.reorder_level === undefined || body.reorder_level === '' ? 0 : Number(body.reorder_level);
  if (!Number.isSafeInteger(reorder) || reorder < 0) fail(400, 'Reorder level must be a whole number');
  const opening = body.opening_qty === undefined || body.opening_qty === '' ? 0 : Number(body.opening_qty);
  if (!Number.isSafeInteger(opening) || opening < 0) fail(400, 'Opening stock must be a whole number');
  const id = nextId('spare_parts', 'SP-');
  db.prepare('INSERT INTO spare_parts (id, name, sku, unit, stock_qty, reorder_level, created_at) VALUES (?,?,?,?,0,?,?)').run(id, name, sku, txt(body.unit, 20) || 'pcs', reorder, Date.now());
  const mf = masterFields(body);
  if (Object.keys(mf).length) db.prepare(`UPDATE spare_parts SET ${Object.keys(mf).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(mf), id);
  if (opening) move(user, id, opening, 'opening', 'manual', null, 'Opening stock');
  audit(user, 'stock_item_created', 'spare_part', id, { name, sku, reorder_level: reorder, opening, ...mf });
  return movements(user, id);
}
function updateItem(user, partId, body = {}) {
  guardEdit(user);
  const p = db.prepare('SELECT * FROM spare_parts WHERE id = ?').get(String(partId || ''));
  if (!p) fail(404, 'Item not found');
  const sets = []; const vals = [];
  if (body.name !== undefined) { const n = txt(body.name, 180); if (n.length < 2) fail(400, 'Enter the item name'); sets.push('name = ?'); vals.push(n); }
  if (body.sku !== undefined) { const s = txt(body.sku, 60); if (!s) fail(400, 'Enter the item code'); if (db.prepare('SELECT id FROM spare_parts WHERE LOWER(sku) = LOWER(?) AND id != ?').get(s, p.id)) fail(409, `Item code ${s} already exists`); sets.push('sku = ?'); vals.push(s); }
  if (body.unit !== undefined) { sets.push('unit = ?'); vals.push(txt(body.unit, 20) || 'pcs'); }
  if (body.reorder_level !== undefined) { const r = Number(body.reorder_level); if (!Number.isSafeInteger(r) || r < 0) fail(400, 'Reorder level must be a whole number'); sets.push('reorder_level = ?'); vals.push(r); }
  const mf = masterFields(body);
  for (const [k, v] of Object.entries(mf)) { sets.push(`${k} = ?`); vals.push(v); }
  if (body.stock_qty !== undefined) fail(400, 'Stock changes only through a receipt, issue, transfer or approved adjustment');
  if (!sets.length) fail(400, 'Nothing to change');
  const before = Object.fromEntries(Object.keys(body).filter((k) => k in p).map((k) => [k, p[k]]));
  db.prepare(`UPDATE spare_parts SET ${sets.join(', ')} WHERE id = ?`).run(...vals, p.id);
  audit(user, 'stock_item_updated', 'spare_part', p.id, { before, after: { ...body } });
  return movements(user, p.id);
}
// 3 Dec 2026 (spec 2.13): an adjustment is a request that another approver approves (services/stores-plan.js).
function adjust(user, partId, body = {}) {
  guardEdit(user);
  const r = sp().requestAdjustment(user, partId, body);
  return { ...movements(user, partId), adjustment: r.adjustment, duplicate: r.duplicate || undefined };
}

// Issue against an approved job (a BOM line of a job in production) or an approved spare-part request.
function issue(user, body = {}) {
  guardEdit(user);
  const notes = txt(body.notes, 500);
  if (body.spare_request_id) {
    const r = db.prepare('SELECT * FROM spare_part_requests WHERE id = ?').get(String(body.spare_request_id));
    if (!r) fail(404, 'Spare request not found');
    if (r.status !== 'approved') fail(409, r.status === 'pending' ? 'This spare request has not been approved yet' : `This spare request is already ${r.status}`);
    const now = Date.now();
    db.transaction(() => {
      move(user, r.part_id, -num(r.qty), 'issue', 'spare_request', r.id, notes || null);
      db.prepare("UPDATE spare_part_requests SET status = 'dispatched', decided_by = ?, decided_at = ? WHERE id = ?").run(user.id, now, r.id);
    }).immediate();
    audit(user, 'spare_request_dispatched', 'spare_part_request', r.id, { previous_status: r.status, part_id: r.part_id, qty: r.qty, via: 'purchase_panel' });
    try { const part = db.prepare('SELECT name FROM spare_parts WHERE id = ?').get(r.part_id); require('../routes/notifications').notifySpareRequestDecision(r, 'dispatched', part ? part.name : null); } catch (_) { /* never block */ }
    return { issued: true, spare_request_id: r.id };
  }
  const m = db.prepare('SELECT m.*, o.stage, o.dispatch_status, o.lead_id FROM production_materials m JOIN orders o ON o.id = m.order_id WHERE m.id = ?').get(Number(body.material_id));
  if (!m) fail(404, 'Choose the production BOM line to issue against');
  if (m.stage !== 'Production & Dispatch' || m.dispatch_status === 'dispatched') fail(409, 'Parts are issued only to jobs that are in production');
  if (m.status === 'issued') fail(409, 'This BOM line has already been issued');
  const partId = txt(body.part_id, 40) || m.part_id;
  if (!partId) fail(400, 'Choose the stock item to issue');
  const qty = wholeQty(body.qty || m.qty, 'Quantity');
  db.transaction(() => {
    move(user, partId, -qty, 'issue', 'production_job', m.order_id, notes || `BOM line ${m.id}: ${m.description}`);
    db.prepare("UPDATE production_materials SET status = 'issued', part_id = ?, notes = ?, updated_by = ?, updated_at = ? WHERE id = ?")
      .run(partId, txt(`${m.notes ? `${m.notes}. ` : ''}Issued ${qty} from stores`, 500), user.id, Date.now(), m.id);
  }).immediate();
  audit(user, 'stock_issued_to_job', 'order', m.order_id, { material_id: m.id, part_id: partId, qty });
  notify(tierUsers(['production'], user.id), `issue:${m.id}`, `Material issued: order ${m.order_id}`, `${m.description}: ${qty} issued from stores.`, m.lead_id);
  return { issued: true, material_id: m.id };
}

/* ------------------------------------------------------------------ purchase requests */

function createPr(user, body = {}) {
  guardEdit(user);
  const source = PR_SOURCES[body.source] ? body.source : 'manual';
  const reason = txt(body.reason, 1000);
  const neededBy = dateMs(body.needed_by);
  if (Number.isNaN(neededBy)) fail(400, 'Needed-by date is not valid');
  let lines = Array.isArray(body.lines) ? body.lines : [];
  // From production shortages: one line per BOM line (not already on an open request).
  if (Array.isArray(body.material_ids) && body.material_ids.length) {
    const ids = body.material_ids.map(Number).filter(Boolean);
    const rows = db.prepare(`SELECT * FROM production_materials WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids);
    const taken = new Set(db.prepare(`SELECT pl.material_id FROM purchase_request_lines pl JOIN purchase_requests p ON p.id = pl.pr_id WHERE p.status NOT IN ('rejected','cancelled') AND pl.material_id IS NOT NULL`).all().map((r) => r.material_id));
    const dup = rows.filter((r) => taken.has(r.id));
    if (dup.length) fail(409, `Already on a purchase request: ${dup.map((r) => r.description).join(', ')}`);
    lines = rows.map((r) => ({ part_id: r.part_id, item_code: r.item_code, description: r.description, qty: r.qty || 1, unit: r.unit, material_id: r.id, order_id: r.order_id }));
  }
  if (!lines.length) fail(400, 'Add at least one item');
  if (lines.length > 50) fail(400, 'Keep a purchase request to 50 lines');
  const clean = lines.map((l, i) => {
    const part = l.part_id ? db.prepare('SELECT id, sku, name, unit FROM spare_parts WHERE id = ?').get(String(l.part_id)) : null;
    if (l.part_id && !part) fail(400, `Line ${i + 1}: stock item not found`);
    const description = txt(l.description, 300) || (part ? part.name : '');
    if (description.length < 2) fail(400, `Line ${i + 1}: enter the description`);
    let estPrice = null;
    if (mayPrice(user) && l.est_price !== undefined && l.est_price !== '' && l.est_price !== null) { estPrice = Number(l.est_price); if (!Number.isFinite(estPrice) || estPrice < 0) fail(400, `Line ${i + 1}: estimated price must be a positive number`); }
    return { part_id: part ? part.id : null, item_code: txt(l.item_code, 60) || (part ? part.sku : null), description, qty: posQty(l.qty, `Line ${i + 1} quantity`), unit: txt(l.unit, 20) || (part ? part.unit : null), material_id: l.material_id ? Number(l.material_id) : null, spare_request_id: txt(l.spare_request_id, 40) || null, notes: txt(l.notes, 300) || null, order_id: l.order_id || null, est_price: estPrice };
  });
  const orderIds = [...new Set(clean.map((l) => l.order_id).filter(Boolean))];
  if (source === 'manual' && reason.length < 5) fail(400, 'Give the reason for this purchase request (at least 5 characters)');
  const mrId = txt(body.mr_id, 40) || null;
  if (mrId) { let ok = null; try { ok = db.prepare('SELECT 1 FROM material_requests WHERE id = ?').get(mrId); } catch (_) { ok = null; } if (!ok) fail(400, `Material Request ${mrId} not found`); }
  const id = nextId('purchase_requests', 'PR-'); const now = Date.now();
  const submit = body.submit === true || body.submit === 'true';
  db.transaction(() => {
    db.prepare('INSERT INTO purchase_requests (id, status, source, order_id, needed_by, reason, requested_by, requested_at, submitted_at, updated_at, mr_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .run(id, submit ? 'submitted' : 'draft', source, orderIds.length === 1 ? orderIds[0] : null, neededBy, reason || null, user.id, now, submit ? now : null, now, mrId);
    const ins = db.prepare('INSERT INTO purchase_request_lines (pr_id, part_id, item_code, description, qty, unit, material_id, spare_request_id, notes, est_price) VALUES (?,?,?,?,?,?,?,?,?,?)');
    for (const l of clean) ins.run(id, l.part_id, l.item_code, l.description, l.qty, l.unit, l.material_id, l.spare_request_id, l.notes, l.est_price);
  })();
  audit(user, 'purchase_request_created', 'purchase_request', id, { source, lines: clean.length, submitted: submit, mr_id: mrId });
  if (submit) notify(approvers(user.id), `pr:${id}`, `Purchase request ${id} to approve`, `${clean.length} item${clean.length > 1 ? 's' : ''}: ${clean.map((l) => l.description).slice(0, 3).join(', ')}`);
  return prRows(user, 'all').find((r) => r.id === id);
}
function getPr(id) { const r = db.prepare('SELECT * FROM purchase_requests WHERE id = ?').get(String(id || '')); if (!r) fail(404, 'Purchase request not found'); return r; }
function submitPr(user, id) {
  guardEdit(user);
  const r = getPr(id);
  if (Number(r.requested_by) !== Number(user.id) && user.role !== 'admin') fail(403, 'Only the person who raised it can submit it');
  if (r.status !== 'draft') fail(409, `This purchase request is already ${r.status}`);
  db.prepare("UPDATE purchase_requests SET status = 'submitted', submitted_at = ?, updated_at = ? WHERE id = ?").run(Date.now(), Date.now(), r.id);
  audit(user, 'purchase_request_submitted', 'purchase_request', r.id, {});
  notify(approvers(user.id), `pr:${r.id}`, `Purchase request ${r.id} to approve`, txt(r.reason, 200) || 'Purchase request submitted');
  return prRows(user, 'all').find((x) => x.id === r.id);
}
function decidePr(user, id, body = {}) {
  guard(user);
  const r = getPr(id);
  if (!mayApprove(user)) fail(403, 'You do not have the right to approve purchase requests');
  const own = sp().checkNotOwn(user, r.requested_by, 'purchase request');
  if (r.status !== 'submitted') fail(409, r.status === 'draft' ? 'This purchase request has not been submitted' : `This purchase request is already ${r.status}`);
  const decision = body.decision; const note = txt(body.note, 1000);
  if (!['approve', 'reject'].includes(decision)) fail(400, 'Decision must be approve or reject');
  if (decision === 'reject' && note.length < 5) fail(400, 'Give the reason for rejecting (at least 5 characters)');
  const status = decision === 'approve' ? 'approved' : 'rejected';
  db.prepare('UPDATE purchase_requests SET status = ?, decided_by = ?, decided_at = ?, decision_note = ?, updated_at = ?, self_approved = ? WHERE id = ?').run(status, user.id, Date.now(), note || null, Date.now(), own ? 1 : 0, r.id);
  audit(user, `purchase_request_${status}`, 'purchase_request', r.id, { note: note || null, previous_status: r.status, self_approved: own });
  notify([r.requested_by], `pr:${r.id}:${status}`, `Purchase request ${r.id} ${status}`, note || (status === 'approved' ? 'You can now raise the purchase order.' : ''));
  return prRows(user, 'all').find((x) => x.id === r.id);
}
function cancelPr(user, id, body = {}) {
  guardEdit(user);
  const r = getPr(id);
  if (!['draft', 'submitted', 'approved'].includes(r.status)) fail(409, `A ${r.status} purchase request cannot be cancelled`);
  if (db.prepare("SELECT id FROM purchase_orders WHERE pr_id = ? AND status != 'cancelled'").get(r.id)) fail(409, 'Cancel its purchase order first');
  const reason = txt(body.reason, 500);
  if (reason.length < 5) fail(400, 'Give the reason for cancelling (at least 5 characters)');
  db.prepare("UPDATE purchase_requests SET status = 'cancelled', decision_note = ?, updated_at = ? WHERE id = ?").run(reason, Date.now(), r.id);
  audit(user, 'purchase_request_cancelled', 'purchase_request', r.id, { reason });
  return prRows(user, 'all').find((x) => x.id === r.id);
}

/* ------------------------------------------------------------------ purchase orders */

function getPo(id) { const p = db.prepare('SELECT * FROM purchase_orders WHERE id = ?').get(String(id || '')); if (!p) fail(404, 'Purchase order not found'); return p; }
const poOut = (user, id) => poRows(user, 'all').find((x) => x.id === id);

function createPo(user, body = {}) {
  guardEdit(user);
  const pr = getPr(body.pr_id);
  if (pr.status !== 'approved') fail(409, 'A purchase order is raised only from an approved purchase request');
  if (db.prepare("SELECT id FROM purchase_orders WHERE pr_id = ? AND status != 'cancelled'").get(pr.id)) fail(409, 'This purchase request already has a purchase order');
  const vendor = db.prepare('SELECT * FROM vendors WHERE id = ?').get(String(body.vendor_id || ''));
  if (!vendor) fail(400, 'Choose the vendor');
  if (vendor.status !== 'active') fail(409, 'This vendor is inactive');
  const expected = dateMs(body.expected_date);
  if (Number.isNaN(expected)) fail(400, 'Expected delivery date is not valid');
  const prLines = db.prepare('SELECT * FROM purchase_request_lines WHERE pr_id = ? ORDER BY id').all(pr.id);
  const given = new Map((Array.isArray(body.lines) ? body.lines : []).map((l) => [Number(l.pr_line_id), l]));
  const price = mayPrice(user);
  const lines = prLines.map((l) => {
    const g = given.get(l.id) || {};
    const qty = g.qty === undefined || g.qty === '' ? num(l.qty) : posQty(g.qty, `${l.description} quantity`);
    if (qty > num(l.qty)) fail(400, `${l.description}: the order quantity cannot be more than requested (${l.qty})`);
    let unitPrice = null;
    if (price && g.unit_price !== undefined && g.unit_price !== '' && g.unit_price !== null) { unitPrice = Number(g.unit_price); if (!Number.isFinite(unitPrice) || unitPrice < 0) fail(400, `${l.description}: supplier price must be a positive number`); }
    let tax = null;
    if (price && g.tax_pct !== undefined && g.tax_pct !== '' && g.tax_pct !== null) { tax = Number(g.tax_pct); if (!Number.isFinite(tax) || tax < 0 || tax > 100) fail(400, `${l.description}: tax must be 0 to 100 %`); }
    return { ...l, qty, unit_price: unitPrice, tax_pct: tax };
  });
  // Payment terms are vendor financial data: set only with that right; otherwise the vendor's own terms are copied.
  if (body.payment_terms !== undefined && body.payment_terms !== '' && !sp().mayFin(user, 'E')) fail(403, 'Payment terms need the vendor financial right');
  const payTerms = txt(body.payment_terms, 300) || vendor.payment_terms || null;
  const id = nextId('purchase_orders', 'PO-'); const now = Date.now();
  db.transaction(() => {
    db.prepare("INSERT INTO purchase_orders (id, pr_id, vendor_id, status, expected_date, notes, created_by, created_at, updated_at, terms, payment_terms) VALUES (?,?,?,'draft',?,?,?,?,?,?,?)")
      .run(id, pr.id, vendor.id, expected, txt(body.notes, 1000) || null, user.id, now, now, txt(body.terms, 1000) || null, payTerms);
    const ins = db.prepare('INSERT INTO purchase_order_lines (po_id, pr_line_id, part_id, item_code, description, qty, unit, unit_price, tax_pct) VALUES (?,?,?,?,?,?,?,?,?)');
    for (const l of lines) ins.run(id, l.id, l.part_id, l.item_code, l.description, l.qty, l.unit, l.unit_price, l.tax_pct);
    db.prepare("UPDATE purchase_requests SET status = 'ordered', updated_at = ? WHERE id = ?").run(now, pr.id);
  })();
  audit(user, 'purchase_order_created', 'purchase_order', id, { pr_id: pr.id, vendor_id: vendor.id, lines: lines.length });
  if (body.submit === true || body.submit === 'true') return submitPo(user, id);
  return poOut(user, id);
}
function submitPo(user, id) {
  guardEdit(user);
  const p = getPo(id);
  if (p.status !== 'draft') fail(409, `This purchase order is already ${p.status}`);
  db.prepare("UPDATE purchase_orders SET status = 'submitted', submitted_at = ?, updated_at = ? WHERE id = ?").run(Date.now(), Date.now(), p.id);
  audit(user, 'purchase_order_submitted', 'purchase_order', p.id, {});
  const poApprovers = new Set(approvers(p.created_by));
  if (poLimit() > 0) db.prepare("SELECT * FROM users WHERE is_active = 1 AND tier = 'purchase_stores'").all().filter((u) => Number(u.id) !== Number(p.created_by) && mayApprovePo(u, p.id)).forEach((u) => poApprovers.add(u.id));
  notify([...poApprovers], `po:${p.id}`, `Purchase order ${p.id} to approve`, `Vendor ${(db.prepare('SELECT name FROM vendors WHERE id = ?').get(p.vendor_id) || {}).name || ''}`);
  return poOut(user, p.id);
}
function decidePo(user, id, body = {}) {
  guard(user);
  const p = getPo(id);
  if (!mayApprovePo(user, p.id)) fail(403, poLimit() > 0 ? 'Above your approval limit (or a line has no price): the Super Admin approves this purchase order' : 'You do not have the right to approve purchase orders');
  const own = sp().checkNotOwn(user, p.created_by, 'purchase order');
  if (p.status !== 'submitted') fail(409, p.status === 'draft' ? 'This purchase order has not been submitted' : `This purchase order is already ${p.status}`);
  const decision = body.decision; const note = txt(body.note, 1000);
  if (!['approve', 'reject'].includes(decision)) fail(400, 'Decision must be approve or reject');
  if (decision === 'reject' && note.length < 5) fail(400, 'Give the reason for rejecting (at least 5 characters)');
  const status = decision === 'approve' ? 'approved' : 'rejected';
  db.transaction(() => {
    db.prepare('UPDATE purchase_orders SET status = ?, decided_by = ?, decided_at = ?, decision_note = ?, updated_at = ?, self_approved = ? WHERE id = ?').run(status, user.id, Date.now(), note || null, Date.now(), own ? 1 : 0, p.id);
    if (status === 'rejected' && p.pr_id) db.prepare("UPDATE purchase_requests SET status = 'approved', updated_at = ? WHERE id = ? AND status = 'ordered'").run(Date.now(), p.pr_id);
  })();
  audit(user, `purchase_order_${status}`, 'purchase_order', p.id, { note: note || null, previous_status: p.status, value: poValue(p.id), self_approved: own });
  notify([p.created_by], `po:${p.id}:${status}`, `Purchase order ${p.id} ${status}`, note || (status === 'approved' ? 'Send it to the supplier.' : ''));
  return poOut(user, p.id);
}
function sendPo(user, id) {
  guardEdit(user);
  const p = getPo(id);
  if (p.status !== 'approved') fail(409, p.status === 'submitted' ? 'This purchase order is waiting for approval' : `This purchase order is ${p.status}`);
  const now = Date.now();
  const lines = db.prepare('SELECT pl.*, prl.material_id FROM purchase_order_lines pl LEFT JOIN purchase_request_lines prl ON prl.id = pl.pr_line_id WHERE pl.po_id = ?').all(p.id);
  db.transaction(() => {
    db.prepare("UPDATE purchase_orders SET status = 'sent', sent_at = ?, sent_by = ?, updated_at = ? WHERE id = ?").run(now, user.id, now, p.id);
    for (const l of lines) if (l.material_id) {
      db.prepare("UPDATE production_materials SET status = 'ordered', notes = ?, updated_by = ?, updated_at = ? WHERE id = ? AND status IN ('required','short')")
        .run(txt(`On ${p.id}${p.expected_date ? `, expected ${new Date(p.expected_date).toLocaleDateString('en-IN')}` : ''}`, 500), user.id, now, l.material_id);
    }
  })();
  audit(user, 'purchase_order_sent', 'purchase_order', p.id, { expected_date: p.expected_date || null });
  const jobs = [...new Set(lines.filter((l) => l.material_id).map((l) => (db.prepare('SELECT order_id FROM production_materials WHERE id = ?').get(l.material_id) || {}).order_id).filter(Boolean))];
  if (jobs.length) notify(tierUsers(['production'], user.id), `po:${p.id}:sent`, `Material ordered: ${jobs.join(', ')}`, `${p.id} sent to the supplier${p.expected_date ? `, expected ${new Date(p.expected_date).toLocaleDateString('en-IN')}` : ''}.`);
  return poOut(user, p.id);
}
function cancelPo(user, id, body = {}) {
  guardEdit(user);
  const p = getPo(id);
  if (!['draft', 'submitted', 'approved', 'sent'].includes(p.status)) fail(409, `A ${p.status} purchase order cannot be cancelled`);
  if (db.prepare('SELECT id FROM goods_receipts WHERE po_id = ?').get(p.id)) fail(409, 'Goods have been received against this purchase order');
  const reason = txt(body.reason, 500);
  if (reason.length < 5) fail(400, 'Give the reason for cancelling (at least 5 characters)');
  db.transaction(() => {
    db.prepare("UPDATE purchase_orders SET status = 'cancelled', decision_note = ?, updated_at = ? WHERE id = ?").run(reason, Date.now(), p.id);
    if (p.pr_id) db.prepare("UPDATE purchase_requests SET status = 'approved', updated_at = ? WHERE id = ? AND status = 'ordered'").run(Date.now(), p.pr_id);
  })();
  audit(user, 'purchase_order_cancelled', 'purchase_order', p.id, { reason });
  return poOut(user, p.id);
}

// Goods receipt (spec 2.13, 3 Dec 2026). Per line: received, accepted, damaged (rest = rejected), batch / serial, store
// location, and the quantity on the vendor's delivery note (invoiced). Only accepted goods enter stock; rejected, damaged
// and missing quantities become discrepancies that are resolved separately (services/stores-plan.js) and stay due on the
// PO. With inspect_later the goods are recorded as waiting for inspection and nothing enters stock until inspectGrn().
function pendingInspection(poLineId) {
  return num(db.prepare("SELECT SUM(received) AS q FROM goods_receipt_lines WHERE po_line_id = ? AND status = 'pending_inspection'").get(poLineId).q);
}
function grnSplit(l, g, received, labelPrefix) {
  const damaged = g.damaged === '' || g.damaged === undefined || g.damaged === null ? 0 : Number(g.damaged);
  if (!Number.isSafeInteger(damaged) || damaged < 0 || damaged > received) fail(400, `${labelPrefix}: damaged must be between 0 and the received quantity`);
  const accepted = g.accepted === '' || g.accepted === undefined || g.accepted === null ? received - damaged : Number(g.accepted);
  if (!Number.isSafeInteger(accepted) || accepted < 0 || accepted + damaged > received) fail(400, `${labelPrefix}: accepted must be between 0 and the received quantity`);
  const remarks = txt(g.remarks, 300);
  if (accepted < received && remarks.length < 3) fail(400, `${labelPrefix}: say why ${received - accepted} were not accepted`);
  return { accepted, damaged, rejected: received - accepted - damaged, remarks };
}
function postAccepted(user, p, grn, r, now) {
  let partId = r.l.part_id;
  if (!partId && r.accepted > 0) {
    const bySku = r.l.item_code ? db.prepare('SELECT id FROM spare_parts WHERE LOWER(sku) = LOWER(?)').get(r.l.item_code) : null;
    partId = bySku ? bySku.id : nextId('spare_parts', 'SP-');
    if (!bySku) db.prepare('INSERT INTO spare_parts (id, name, sku, unit, stock_qty, reorder_level, created_at) VALUES (?,?,?,?,0,0,?)').run(partId, r.l.description, r.l.item_code || partId, r.l.unit || 'pcs', now);
    db.prepare('UPDATE purchase_order_lines SET part_id = ? WHERE id = ?').run(partId, r.l.id);
  }
  const bad = r.received - r.accepted;
  if (r.accepted > 0) require('./inventory').postMovement(user, partId, r.accepted, 'grn', { refType: 'grn', refId: grn, notes: `${p.id}${bad ? `, ${bad} not accepted: ${r.remarks}` : ''}`, location: r.location || null, batch: [r.batch, r.serial].filter(Boolean).join(' / ') || null });
  db.prepare('UPDATE purchase_order_lines SET accepted_qty = accepted_qty + ? WHERE id = ?').run(r.accepted, r.l.id);
  const ins = db.prepare('INSERT INTO grn_discrepancies (grn_id, grn_line_id, po_id, po_line_id, part_id, description, kind, qty, remarks, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
  if (r.rejected > 0) ins.run(grn, r.lineId, p.id, r.l.id, partId || null, r.l.description, 'rejected', r.rejected, r.remarks || null, user.id, now);
  if (r.damaged > 0) ins.run(grn, r.lineId, p.id, r.l.id, partId || null, r.l.description, 'damaged', r.damaged, r.remarks || null, user.id, now);
  const after = db.prepare('SELECT qty, accepted_qty FROM purchase_order_lines WHERE id = ?').get(r.l.id);
  if (r.l.material_id && num(after.accepted_qty) >= num(after.qty)) {
    db.prepare("UPDATE production_materials SET status = 'received', part_id = COALESCE(part_id, ?), notes = ?, updated_by = ?, updated_at = ? WHERE id = ? AND status IN ('required','short','ordered')")
      .run(partId, txt(`Received on ${grn} (${p.id})`, 500), user.id, now, r.l.material_id);
    return r.l.material_id;
  }
  return null;
}
function poStatusAfterReceipt(poId, now) {
  const open = db.prepare('SELECT COUNT(*) AS n FROM purchase_order_lines WHERE po_id = ? AND accepted_qty < qty').get(poId).n;
  db.prepare('UPDATE purchase_orders SET status = ?, updated_at = ? WHERE id = ?').run(open ? 'partly_received' : 'received', now, poId);
}
function afterReceiptNotices(user, p, grn, rows, receivedMaterials) {
  if (receivedMaterials.length) {
    const jobs = [...new Set(receivedMaterials.map((mid) => (db.prepare('SELECT order_id FROM production_materials WHERE id = ?').get(mid) || {}).order_id).filter(Boolean))];
    notify(tierUsers(['production'], user.id), `grn:${grn}`, `Material received: ${jobs.join(', ')}`, `${grn} on ${p.id}: material for ${jobs.join(', ')} is in stores.`);
  }
  const accepted = rows.reduce((s, r) => s + r.accepted, 0);
  // Material Requests waiting on this purchase: tell the requester and Stores that the goods are in.
  if (accepted > 0 && p.pr_id) {
    let mrs = [];
    try { mrs = db.prepare('SELECT DISTINCT m.id, m.requested_by FROM material_request_lines l JOIN material_requests m ON m.id = l.mr_id WHERE l.pr_id = ?').all(p.pr_id); } catch (_) { mrs = []; }
    for (const m of mrs) notify([m.requested_by, ...tierUsers(['purchase_stores'], user.id)], `grnmr:${grn}:${m.id}`, `Goods received for ${m.id}`, `${grn} on ${p.id}: approve and issue the material on ${m.id}.`);
  }
  const bad = rows.filter((r) => r.rejected || r.damaged);
  if (bad.length) notify([p.created_by, ...tierUsers(['purchase_stores'], user.id)], `grnbad:${grn}`, `Damaged / rejected goods: ${grn}`, bad.map((r) => `${r.l.description}: ${r.rejected ? `${r.rejected} rejected` : ''}${r.rejected && r.damaged ? ', ' : ''}${r.damaged ? `${r.damaged} damaged` : ''}`).join('; '));
}

function receive(user, id, body = {}) {
  guardEdit(user);
  const p = getPo(id);
  if (!['sent', 'partly_received'].includes(p.status)) fail(409, p.status === 'approved' ? 'Mark the purchase order as sent to the supplier first' : `Goods cannot be received on a ${p.status} purchase order`);
  const later = body.inspect_later === true || body.inspect_later === 'true';
  const given = Array.isArray(body.lines) ? body.lines : [];
  const poLines = new Map(db.prepare('SELECT pl.*, prl.material_id FROM purchase_order_lines pl LEFT JOIN purchase_request_lines prl ON prl.id = pl.pr_line_id WHERE pl.po_id = ?').all(p.id).map((l) => [l.id, l]));
  const mismatches = [];
  const rows = given.map((g) => {
    const l = poLines.get(Number(g.po_line_id));
    if (!l) fail(400, 'Unknown purchase order line');
    const received = g.received === '' || g.received === undefined ? 0 : Number(g.received);
    const invoiced = g.invoiced === '' || g.invoiced === undefined || g.invoiced === null ? null : Number(g.invoiced);
    if (invoiced !== null && (!Number.isSafeInteger(invoiced) || invoiced < 0)) fail(400, `${l.description}: delivery-note quantity must be a whole number`);
    if (!received && !invoiced) return null;
    if (!Number.isSafeInteger(received) || received < 0) fail(400, `${l.description}: received quantity must be a whole number`);
    const pending = num(l.qty) - num(l.accepted_qty) - pendingInspection(l.id); // rejected goods go back to the supplier and stay due
    if (received > pending) fail(400, `${l.description}: received ${received} is more than the ${pending} still due`);
    const location = g.location ? sp().checkLocation(g.location, l.part_id ? db.prepare('SELECT * FROM spare_parts WHERE id = ?').get(l.part_id) : null) : null;
    const split = later ? { accepted: 0, damaged: 0, rejected: 0, remarks: txt(g.remarks, 300) } : grnSplit(l, g, received, l.description);
    if (invoiced !== null && invoiced !== received) mismatches.push({ l, invoiced, received });
    return { l, received, invoiced, ...split, batch: txt(g.batch, 60) || null, serial: txt(g.serial, 120) || null, location };
  }).filter(Boolean);
  if (!rows.some((r) => r.received > 0) && !mismatches.length) fail(400, 'Enter the quantity received for at least one line');
  const clientKey = txt(body.client_key, 80);
  if (clientKey) { const dup = db.prepare('SELECT id FROM goods_receipts WHERE po_id = ? AND reference = ? AND received_by = ? AND received_at > ?').get(p.id, `key:${clientKey}`, user.id, Date.now() - 600000); if (dup) return { ...poOut(user, p.id), duplicate: true }; }
  const grn = nextId('goods_receipts', 'GRN-'); const now = Date.now();
  const receivedMaterials = [];
  db.transaction(() => {
    db.prepare('INSERT INTO goods_receipts (id, po_id, reference, notes, received_by, received_at, vendor_id, inspection_status) VALUES (?,?,?,?,?,?,?,?)')
      .run(grn, p.id, txt(body.reference, 80) || (clientKey ? `key:${clientKey}` : null), txt(body.notes, 500) || null, user.id, now, p.vendor_id, later ? 'pending' : 'done');
    for (const r of rows) {
      const info = db.prepare('INSERT INTO goods_receipt_lines (grn_id, po_line_id, received, accepted, rejected, damaged, invoiced, batch, serial, location, status, remarks) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(grn, r.l.id, r.received, r.accepted, r.rejected, r.damaged, r.invoiced, r.batch, r.serial, r.location, later ? 'pending_inspection' : 'accepted', r.remarks || null);
      r.lineId = info.lastInsertRowid;
      db.prepare('UPDATE purchase_order_lines SET received_qty = received_qty + ? WHERE id = ?').run(r.received, r.l.id);
      if (!later) { const mid = postAccepted(user, p, grn, r, now); if (mid) receivedMaterials.push(mid); }
    }
    for (const m of mismatches) if (m.invoiced > m.received) {
      db.prepare('INSERT INTO grn_discrepancies (grn_id, po_id, po_line_id, part_id, description, kind, qty, remarks, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
        .run(grn, p.id, m.l.id, m.l.part_id || null, m.l.description, 'missing', m.invoiced - m.received, `Delivery note says ${m.invoiced}, received ${m.received}`, user.id, now);
    }
    poStatusAfterReceipt(p.id, now);
  }).immediate();
  audit(user, 'goods_received', 'purchase_order', p.id, { grn, inspect_later: later, lines: rows.map((r) => ({ line: r.l.id, received: r.received, accepted: r.accepted, rejected: r.rejected, damaged: r.damaged, invoiced: r.invoiced, batch: r.batch, serial: r.serial, location: r.location })) });
  if (mismatches.length) notify([p.created_by, ...tierUsers(['purchase_stores'], user.id)], `grnmis:${grn}`, `Quantity mismatch: ${grn}`, mismatches.map((m) => `${m.l.description}: delivery note ${m.invoiced}, received ${m.received}`).join('; '));
  if (later) notify(tierUsers(['purchase_stores'], user.id), `grninsp:${grn}`, `Goods waiting for inspection: ${grn}`, `${p.id}: ${rows.length} line(s) received, not yet in stock.`);
  else afterReceiptNotices(user, p, grn, rows, receivedMaterials);
  return { ...poOut(user, p.id), grn_id: grn };
}

/** Inspection of goods recorded with inspect_later: accepted quantities go into stock now. */
function inspectGrn(user, grnId, body = {}) {
  guardEdit(user);
  const g = db.prepare('SELECT * FROM goods_receipts WHERE id = ?').get(String(grnId || ''));
  if (!g) fail(404, 'Goods receipt not found');
  if (g.inspection_status !== 'pending') fail(409, 'This goods receipt is already inspected');
  const p = getPo(g.po_id);
  const pend = db.prepare("SELECT * FROM goods_receipt_lines WHERE grn_id = ? AND status = 'pending_inspection'").all(g.id);
  const given = new Map((Array.isArray(body.lines) ? body.lines : []).map((x) => [Number(x.line_id), x]));
  const poLines = new Map(db.prepare('SELECT pl.*, prl.material_id FROM purchase_order_lines pl LEFT JOIN purchase_request_lines prl ON prl.id = pl.pr_line_id WHERE pl.po_id = ?').all(p.id).map((l) => [l.id, l]));
  const rows = pend.map((gl) => {
    const l = poLines.get(gl.po_line_id);
    const x = given.get(gl.id);
    if (!x) fail(400, `Enter the inspection result for ${l.description}`);
    return { l, lineId: gl.id, received: num(gl.received), ...grnSplit(l, x, num(gl.received), l.description), batch: gl.batch, serial: gl.serial, location: gl.location };
  });
  const now = Date.now(); const receivedMaterials = [];
  db.transaction(() => {
    for (const r of rows) {
      db.prepare("UPDATE goods_receipt_lines SET accepted = ?, rejected = ?, damaged = ?, remarks = COALESCE(?, remarks), status = 'accepted' WHERE id = ?").run(r.accepted, r.rejected, r.damaged, r.remarks || null, r.lineId);
      const mid = postAccepted(user, p, g.id, r, now); if (mid) receivedMaterials.push(mid);
    }
    db.prepare("UPDATE goods_receipts SET inspection_status = 'done', inspected_by = ?, inspected_at = ? WHERE id = ?").run(user.id, now, g.id);
    poStatusAfterReceipt(p.id, now);
  }).immediate();
  audit(user, 'goods_inspected', 'purchase_order', p.id, { grn: g.id, lines: rows.map((r) => ({ line: r.l.id, accepted: r.accepted, rejected: r.rejected, damaged: r.damaged })) });
  afterReceiptNotices(user, p, g.id, rows, receivedMaterials);
  return { ...poOut(user, p.id), grn_id: g.id };
}

/* ------------------------------------------------------------------ vendors */

const GSTIN = /^[0-9]{2}[A-Z0-9]{13}$/;
function vendorFields(body, partial) {
  const out = {};
  const set = (k, v) => { if (v !== undefined) out[k] = v; };
  if (!partial || body.name !== undefined) { const n = txt(body.name, 150); if (n.length < 2) fail(400, 'Enter the vendor name'); out.name = n; }
  set('contact_person', body.contact_person !== undefined ? txt(body.contact_person, 100) || null : undefined);
  if (body.phone !== undefined) { const p = txt(body.phone, 20); if (p && !/^[0-9+\-\s]{6,20}$/.test(p)) fail(400, 'Phone number is not valid'); out.phone = p || null; }
  if (body.email !== undefined) { const e = txt(body.email, 120); if (e && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) fail(400, 'Email is not valid'); out.email = e || null; }
  if (body.gstin !== undefined) { const g = txt(body.gstin, 15).toUpperCase(); if (g && !GSTIN.test(g)) fail(400, 'GSTIN must be 15 characters (for example 29ABCDE1234F1Z5)'); out.gstin = g || null; }
  set('address', body.address !== undefined ? txt(body.address, 300) || null : undefined);
  set('city', body.city !== undefined ? txt(body.city, 60) || null : undefined);
  set('state', body.state !== undefined ? txt(body.state, 60) || null : undefined);
  set('categories', body.categories !== undefined ? txt(body.categories, 200) || null : undefined);
  if (body.lead_time_days !== undefined && body.lead_time_days !== '') { const d = Number(body.lead_time_days); if (!Number.isSafeInteger(d) || d < 0 || d > 365) fail(400, 'Lead time must be 0 to 365 days'); out.lead_time_days = d; }
  if (body.status !== undefined) { if (!['active', 'inactive'].includes(body.status)) fail(400, 'Status must be active or inactive'); out.status = body.status; }
  set('notes', body.notes !== undefined ? txt(body.notes, 500) || null : undefined);
  if (body.code !== undefined) out.code = txt(body.code, 30).toUpperCase() || null;
  return out;
}
function addVendor(user, body = {}) {
  guardEdit(user);
  const f = { ...vendorFields(body, false), ...sp().vendorFinFields(user, body) };
  if (db.prepare('SELECT id FROM vendors WHERE LOWER(name) = LOWER(?)').get(f.name)) fail(409, 'A vendor with this name already exists');
  if (f.code && db.prepare('SELECT id FROM vendors WHERE LOWER(code) = LOWER(?)').get(f.code)) fail(409, `Vendor code ${f.code} already exists`);
  const id = nextId('vendors', 'VEN-'); const now = Date.now();
  const row = { id, status: 'active', ...f, created_by: user.id, created_at: now, updated_at: now };
  const keys = Object.keys(row);
  db.prepare(`INSERT INTO vendors (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...keys.map((k) => row[k]));
  if (!f.code) db.prepare('UPDATE vendors SET code = ? WHERE id = ?').run(id, id);
  audit(user, 'vendor_created', 'vendor', id, { name: f.name, code: f.code || id, financial_fields: Object.keys(f).filter((k) => ['payment_terms', 'bank_name', 'bank_account', 'bank_ifsc'].includes(k)) });
  return sp().stripVendor(db.prepare('SELECT * FROM vendors WHERE id = ?').get(id), user);
}
function updateVendor(user, id, body = {}) {
  guardEdit(user);
  const v = db.prepare('SELECT * FROM vendors WHERE id = ?').get(String(id || ''));
  if (!v) fail(404, 'Vendor not found');
  const f = { ...vendorFields(body, true), ...sp().vendorFinFields(user, body) };
  if (!Object.keys(f).length) fail(400, 'Nothing to change');
  if (f.code && db.prepare('SELECT id FROM vendors WHERE LOWER(code) = LOWER(?) AND id != ?').get(f.code, v.id)) fail(409, `Vendor code ${f.code} already exists`);
  if (f.name && db.prepare('SELECT id FROM vendors WHERE LOWER(name) = LOWER(?) AND id != ?').get(f.name, v.id)) fail(409, 'A vendor with this name already exists');
  db.prepare(`UPDATE vendors SET ${Object.keys(f).map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`).run(...Object.values(f), Date.now(), v.id);
  const fin = ['payment_terms', 'bank_name', 'bank_account', 'bank_ifsc'];
  audit(user, 'vendor_updated', 'vendor', v.id, { fields: Object.keys(f), before: Object.fromEntries(Object.keys(f).filter((k) => !fin.includes(k)).map((k) => [k, v[k]])), after: Object.fromEntries(Object.keys(f).filter((k) => !fin.includes(k)).map((k) => [k, f[k]])) });
  return sp().stripVendor(db.prepare('SELECT * FROM vendors WHERE id = ?').get(v.id), user);
}

module.exports = {
  ensureSchema, summary, requirements, requests, orders, stock, movements, vendors, addItem, updateItem, adjust, issue,
  createPr, submitPr, decidePr, cancelPr, createPo, submitPo, decidePo, sendPo, cancelPo, receive, inspectGrn, addVendor, updateVendor, PANEL_TIERS,
  mayUse, mayEdit, mayPrice, mayApprove,
};
