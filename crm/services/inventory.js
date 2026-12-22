'use strict';

/**
 * Shared inventory (3 Dec 2026, specs 2.12 Production + 2.13 Purchase / Stores: "Production and Purchase / Stores must
 * use the same material records and stock database ... every stock change must be linked to an authorised transaction").
 *
 *  - Material master = spare_parts (one row per material or spare part, item code = sku). Extra master fields are added
 *    here: category, location (store), min / max level, machine compatibility, preferred vendor, kind (material / spare).
 *  - The ONLY way stock changes is postMovement(): it moves spare_parts.stock_qty and writes one stock_movements row with
 *    the balance after, the transaction type and its reference (GRN, material issue, return, transfer, approved
 *    adjustment, spare dispatch ...). Stock never goes below zero. Callers wrap it in their own db transaction.
 *  - Reserved = quantities approved for issue on Material Requests but not issued yet (services/material-requests.js);
 *    available = stock - reserved. Nothing stores a second balance.
 */

const db = require('../db');

const TYPES = ['opening', 'grn', 'issue', 'return', 'adjustment', 'transfer_out', 'transfer_in', 'spare_dispatch', 'reconciliation'];
const KINDS = ['material', 'spare', 'both'];
const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

let ready = false;
function ensureSchema() {
  if (ready) return;
  db.exec(`CREATE TABLE IF NOT EXISTS stock_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT, part_id TEXT NOT NULL, type TEXT NOT NULL, qty REAL NOT NULL, balance_after REAL NOT NULL,
      ref_type TEXT, ref_id TEXT, notes TEXT, created_by INTEGER, created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_stock_movements_part ON stock_movements(part_id, created_at);`);
  const add = (table, col, type) => {
    try { if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`); } catch (_) { /* created elsewhere */ }
  };
  add('spare_parts', 'category', 'TEXT');
  add('spare_parts', 'location', 'TEXT');
  add('spare_parts', 'min_level', 'INTEGER');
  add('spare_parts', 'max_level', 'INTEGER');
  add('spare_parts', 'machine_compat', 'TEXT');
  add('spare_parts', 'vendor_id', 'TEXT');
  add('spare_parts', 'item_kind', "TEXT DEFAULT 'both'");
  add('stock_movements', 'location', 'TEXT');
  add('stock_movements', 'batch', 'TEXT');
  ready = true;
}

/**
 * Moves stock and writes the ledger row. delta > 0 adds, delta < 0 removes (refused when it would go below zero).
 * Whole units only (spare_parts.stock_qty is an INTEGER column). Returns the balance after.
 */
function postMovement(user, partId, delta, type, opts = {}) {
  ensureSchema();
  if (!TYPES.includes(type)) fail(400, `Unknown stock transaction type ${type}`);
  const d = Number(delta);
  if (!Number.isSafeInteger(d) || d === 0) fail(400, 'Stock quantities are whole units above zero');
  const part = db.prepare('SELECT * FROM spare_parts WHERE id = ?').get(String(partId || ''));
  if (!part) fail(404, 'Item not found');
  // Store location (Phase 2): stock taken out of a named store must be there; with no store named, a store that holds
  // enough is chosen (the item's own store first). Stock coming in goes to the named store or the item's own store.
  let location = opts.location || null;
  try { location = require('./stores-plan').movementLocation(part, d, opts.location); } catch (e) { if (e.status) throw e; }
  const upd = d < 0
    ? db.prepare('UPDATE spare_parts SET stock_qty = stock_qty + ? WHERE id = ? AND stock_qty + ? >= 0').run(d, part.id, d)
    : db.prepare('UPDATE spare_parts SET stock_qty = stock_qty + ? WHERE id = ?').run(d, part.id);
  if (upd.changes !== 1) fail(409, `Not enough stock of ${part.name} (in stock ${part.stock_qty} ${part.unit || ''})`.trim());
  const after = db.prepare('SELECT stock_qty FROM spare_parts WHERE id = ?').get(part.id).stock_qty;
  if (d < 0) { try { require('./stores-plan').stockAlert(part.id, after - d, after); } catch (_) { /* never blocks */ } }
  db.prepare('INSERT INTO stock_movements (part_id, type, qty, balance_after, ref_type, ref_id, notes, location, batch, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(part.id, type, d, after, opts.refType || null, opts.refId == null ? null : String(opts.refId), opts.notes || null, location || part.location || null, opts.batch || null, user ? user.id : null, Date.now());
  return after;
}

/** Quantities approved for issue on Material Requests but not issued yet, per part. */
// 12 Dec 2026 (Purchase / Stores brief: "reserve available stock"): spare-part requests approved but not dispatched yet
// hold their quantity too, so every panel sees the same available figure.
function reservedMap() {
  ensureSchema();
  let m;
  try {
    m = new Map(db.prepare(`SELECT part_id, SUM(MAX(COALESCE(qty_approved, 0) - COALESCE(qty_issued, 0), 0)) AS q FROM material_request_lines
      WHERE part_id IS NOT NULL AND status IN ('available', 'partially_issued') GROUP BY part_id`).all().map((r) => [r.part_id, num(r.q)]));
  } catch (_) { m = new Map(); } // table not created yet
  try {
    for (const r of db.prepare("SELECT part_id, SUM(qty) AS q FROM spare_part_requests WHERE status = 'approved' AND part_id IS NOT NULL GROUP BY part_id").all()) m.set(r.part_id, num(m.get(r.part_id)) + num(r.q));
  } catch (_) { /* table not created yet */ }
  return m;
}
function reservedOf(partId) { return reservedMap().get(partId) || 0; }

/** Stock figures of one part (no prices): stock, reserved, available, levels. */
function stockOf(partId) {
  ensureSchema();
  const p = db.prepare('SELECT id, name, sku, unit, stock_qty, reorder_level, min_level, max_level, category, location, item_kind FROM spare_parts WHERE id = ?').get(String(partId || ''));
  if (!p) return null;
  const reserved = reservedOf(p.id);
  return { ...p, reserved, available: Math.max(num(p.stock_qty) - reserved, 0), low: num(p.reorder_level) > 0 && num(p.stock_qty) <= num(p.reorder_level), out: num(p.stock_qty) <= 0 };
}

/**
 * Ledger check: for every part with movements, the last movement's balance must equal the stock, and the movements must
 * chain (each balance = previous balance + qty). Parts created before the ledger have an implied opening balance.
 */
function ledgerCheck(partIds) {
  ensureSchema();
  const parts = partIds && partIds.length
    ? db.prepare(`SELECT id, stock_qty FROM spare_parts WHERE id IN (${partIds.map(() => '?').join(',')})`).all(...partIds)
    : db.prepare('SELECT id, stock_qty FROM spare_parts').all();
  const bad = [];
  for (const p of parts) {
    const mv = db.prepare('SELECT qty, balance_after FROM stock_movements WHERE part_id = ? ORDER BY id').all(p.id);
    if (!mv.length) continue;
    let bal = num(mv[0].balance_after) - num(mv[0].qty);
    for (const m of mv) { bal += num(m.qty); if (bal !== num(m.balance_after)) { bad.push({ part_id: p.id, problem: 'chain', at: m }); break; } }
    if (num(mv[mv.length - 1].balance_after) !== num(p.stock_qty)) bad.push({ part_id: p.id, problem: 'balance', ledger: mv[mv.length - 1].balance_after, stock: p.stock_qty });
  }
  return bad;
}

module.exports = { ensureSchema, postMovement, reservedMap, reservedOf, stockOf, ledgerCheck, TYPES, KINDS };
