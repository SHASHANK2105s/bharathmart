'use strict';

/**
 * Purchase / Stores, spec 2.13 (Phase 2, 3 Dec 2026). Builds on services/purchase-panel.js (PR, PO, GRN, vendors),
 * services/inventory.js (the only stock writer) and services/material-requests.js (the shared MR record).
 *
 *  Rules (Super Admin, Setup): store locations, the self-approval exception (off by default; when on, an approver may
 *                 decide their own PR / PO / adjustment / count, and every such decision is audited as self-approved).
 *  Dashboard      13 cards (total MRs ... pending vendor bills), each with its filtered list; filters date, vendor,
 *                 material category, MR status, PO status, store.
 *  Adjustments    a stock adjustment is a request; another approver approves it, and only then the ledger moves.
 *                 A Super Admin's own correction is applied at once (the Super Admin is the final approver), audited.
 *  Transfers      between store locations: transfer_out + transfer_in ledger rows (total stock unchanged).
 *  Reconciliation physical count per store; the variance posts as 'reconciliation' movements after approval, and only
 *                 if the stock has not moved since the count.
 *  GRN discrepancies  rejected / damaged / missing quantities never enter stock; each is resolved separately
 *                 (return to vendor, replacement due, credit note, write off).
 *  Vendor bills   bill number / date / amount against a GRN (vendor financial right).
 *  Documents      attachments on vendors, PRs, POs, GRNs.
 *  Reports        13 reports, CSV export with the export right; stock valuation only with the valuation right.
 *  Sweep          hourly: overdue deliveries (once a day per PO).
 *
 * Permissions (Super Admin matrix): purchase_inventory V/C/E/A/X; vendor_financials V/E (bank details, payment terms,
 * vendor bills); stock_valuation V (valuation report). Neither of the last two is given to any team by default.
 */

const fs = require('fs');
const path = require('path');
const db = require('../db');

const DAY = 86400000;
const RULES_KEY = 'stores_rules';
const DEFAULT_RULES = { self_approval_exception: false, locations: ['Main store'] };
const RESOLUTIONS = { return_to_vendor: 'Returned to vendor', replacement_due: 'Replacement due from vendor', credit_note: 'Credit note from vendor', write_off: 'Written off' };
const DOC_REFS = ['vendor', 'pr', 'po', 'grn'];
const UPLOAD_EXTS = ['.pdf', '.png', '.jpg', '.jpeg', '.doc', '.docx', '.xls', '.xlsx', '.txt', '.csv'];

const fail = (status, message, extra) => { const e = new Error(message); e.status = status; if (extra) e.extra = extra; throw e; };
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const txt = (v, max = 1000) => String(v == null ? '' : v).trim().slice(0, max);
const perm = (user, mod, right) => { try { return require('./rbac-discount-engine').checkModulePermission(user, mod, right); } catch (_) { return false; } };
const isSuperAdmin = (u) => !!u && u.tier === 'super_admin';
const audit = (user, action, type, id, details) => { try { require('../routes/audit-log').audit(user ? user.id : null, action, type, id, details); } catch (_) { /* never blocks */ } };
const pp = () => require('./purchase-panel');
const inv = () => require('./inventory');
const nextId = (table, prefix) => db.nextSequentialId(table, prefix);
const dateMs = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const ms = /^\d+$/.test(String(v)) ? Number(v) : new Date(String(v)).getTime();
  return Number.isFinite(ms) ? ms : NaN;
};
const whole = (v, label, allowNeg) => { const q = Number(v); if (!Number.isSafeInteger(q) || (allowNeg ? q === 0 : q <= 0)) fail(400, `${label} must be a whole number${allowNeg ? ' (not zero)' : ' above zero'}`); return q; };

/* ------------------------------------------------------------------ permissions */

const mayUse = (u) => pp().mayUse(u);
const mayEdit = (u) => pp().mayEdit(u);
const mayApproveBase = (u) => require('./approval-policy').mayDecide(u, !!u && (perm(u, 'purchase_inventory', 'A') || u.role === 'admin'));
const mayFin = (u, right = 'V') => perm(u, 'vendor_financials', right);
const mayValuation = (u) => perm(u, 'stock_valuation', 'V');
const mayExport = (u) => perm(u, 'purchase_inventory', 'X');
function guard(u) { ensureSchema(); if (!mayUse(u)) fail(403, 'The Purchase / Stores panel is for the Purchase and Stores team'); }
function guardEdit(u) { guard(u); if (!mayEdit(u)) fail(403, 'You can view purchasing but not change it'); }

/* ------------------------------------------------------------------ rules (Super Admin) */

function rules() {
  try {
    const r = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(RULES_KEY);
    const v = r ? JSON.parse(r.value) : {};
    const locations = Array.isArray(v.locations) && v.locations.length ? v.locations.map((x) => txt(x, 60)).filter(Boolean) : DEFAULT_RULES.locations;
    return { self_approval_exception: v.self_approval_exception === true, locations };
  } catch (_) { return { ...DEFAULT_RULES }; }
}
function saveRules(user, body = {}) {
  if (!isSuperAdmin(user) && user.role !== 'admin') fail(403, 'Only the Super Admin changes the Purchase / Stores rules');
  const cur = rules();
  const next = { ...cur };
  if (body.self_approval_exception !== undefined) next.self_approval_exception = body.self_approval_exception === true || body.self_approval_exception === 'true';
  if (body.locations !== undefined) {
    const list = (Array.isArray(body.locations) ? body.locations : String(body.locations).split(/[\n,]/)).map((x) => txt(x, 60)).filter(Boolean);
    const uniq = [...new Map(list.map((x) => [x.toLowerCase(), x])).values()];
    if (!uniq.length) fail(400, 'Keep at least one store location');
    if (uniq.length > 30) fail(400, 'Up to 30 store locations');
    next.locations = uniq;
  }
  db.prepare('INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES (?,?,?)').run(RULES_KEY, JSON.stringify(next), Date.now());
  audit(user, 'stores_rules_updated', 'settings', RULES_KEY, { before: cur, after: next });
  return next;
}
/** May this approver decide a record they raised themselves? Only with the configured exception. */
const selfOk = (user) => rules().self_approval_exception && mayApproveBase(user);
function checkNotOwn(user, ownerId, what) {
  const own = Number(ownerId) === Number(user.id);
  if (own && !selfOk(user)) fail(403, `You cannot approve or reject your own ${what}`);
  return own;
}

/* ------------------------------------------------------------------ schema */

let ready = false;
function ensureSchema() {
  if (ready) return;
  pp().ensureSchema();
  inv().ensureSchema();
  try { require('./material-requests').ensureSchema(); } catch (_) { /* optional */ }
  const add = (table, col, type) => {
    try { if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`); } catch (_) { /* created elsewhere */ }
  };
  add('vendors', 'code', 'TEXT');
  add('vendors', 'payment_terms', 'TEXT');
  add('vendors', 'bank_name', 'TEXT');
  add('vendors', 'bank_account', 'TEXT');
  add('vendors', 'bank_ifsc', 'TEXT');
  add('purchase_requests', 'mr_id', 'TEXT');
  add('purchase_requests', 'self_approved', 'INTEGER NOT NULL DEFAULT 0');
  add('purchase_request_lines', 'est_price', 'REAL');
  add('purchase_orders', 'terms', 'TEXT');
  add('purchase_orders', 'payment_terms', 'TEXT');
  add('purchase_orders', 'self_approved', 'INTEGER NOT NULL DEFAULT 0');
  add('purchase_order_lines', 'tax_pct', 'REAL');
  add('goods_receipts', 'vendor_id', 'TEXT');
  add('goods_receipts', 'inspection_status', "TEXT NOT NULL DEFAULT 'done'");
  add('goods_receipts', 'inspected_by', 'INTEGER');
  add('goods_receipts', 'inspected_at', 'INTEGER');
  add('goods_receipts', 'bill_no', 'TEXT');
  add('goods_receipts', 'bill_date', 'INTEGER');
  add('goods_receipts', 'bill_amount', 'REAL');
  add('goods_receipts', 'bill_recorded_by', 'INTEGER');
  add('goods_receipts', 'bill_recorded_at', 'INTEGER');
  add('goods_receipt_lines', 'damaged', 'REAL NOT NULL DEFAULT 0');
  add('goods_receipt_lines', 'invoiced', 'REAL');
  add('goods_receipt_lines', 'batch', 'TEXT');
  add('goods_receipt_lines', 'serial', 'TEXT');
  add('goods_receipt_lines', 'location', 'TEXT');
  add('goods_receipt_lines', 'status', "TEXT NOT NULL DEFAULT 'accepted'");
  db.exec(`
    CREATE TABLE IF NOT EXISTS grn_discrepancies (
      id INTEGER PRIMARY KEY AUTOINCREMENT, grn_id TEXT NOT NULL, grn_line_id INTEGER, po_id TEXT, po_line_id INTEGER, part_id TEXT, description TEXT,
      kind TEXT NOT NULL, qty REAL NOT NULL, remarks TEXT, status TEXT NOT NULL DEFAULT 'open', resolution TEXT, resolution_note TEXT,
      resolved_by INTEGER, resolved_at INTEGER, created_by INTEGER, created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_grn_disc_status ON grn_discrepancies(status);
    CREATE TABLE IF NOT EXISTS stock_adjustments (
      id TEXT PRIMARY KEY, part_id TEXT NOT NULL, delta INTEGER NOT NULL, location TEXT, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
      requested_by INTEGER NOT NULL, requested_at INTEGER NOT NULL, decided_by INTEGER, decided_at INTEGER, decision_note TEXT,
      self_approved INTEGER NOT NULL DEFAULT 0, balance_after REAL, client_key TEXT);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_adj_key ON stock_adjustments(requested_by, client_key) WHERE client_key IS NOT NULL;
    CREATE TABLE IF NOT EXISTS stock_transfers (
      id TEXT PRIMARY KEY, part_id TEXT NOT NULL, qty INTEGER NOT NULL, from_location TEXT NOT NULL, to_location TEXT NOT NULL, notes TEXT,
      created_by INTEGER NOT NULL, created_at INTEGER NOT NULL, client_key TEXT);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_trf_key ON stock_transfers(created_by, client_key) WHERE client_key IS NOT NULL;
    CREATE TABLE IF NOT EXISTS stock_reconciliations (
      id TEXT PRIMARY KEY, location TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'submitted', notes TEXT, counted_by INTEGER NOT NULL, counted_at INTEGER NOT NULL,
      decided_by INTEGER, decided_at INTEGER, decision_note TEXT, self_approved INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS stock_reconciliation_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT, rec_id TEXT NOT NULL, part_id TEXT NOT NULL, system_qty REAL NOT NULL, counted_qty REAL NOT NULL, variance REAL NOT NULL, reason TEXT);
    CREATE TABLE IF NOT EXISTS stores_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT, ref_type TEXT NOT NULL, ref_id TEXT NOT NULL, title TEXT, file_path TEXT NOT NULL, original_name TEXT,
      uploaded_by INTEGER, uploaded_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_stores_docs_ref ON stores_documents(ref_type, ref_id);
    CREATE TABLE IF NOT EXISTS stores_alerts_sent (key TEXT PRIMARY KEY, sent_at INTEGER NOT NULL);
  `);
  ready = true;
}

/* ------------------------------------------------------------------ helpers */

const names = () => new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [u.id, u.name]));
function storesTeam(except) { return db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'purchase_stores'").all().map((u) => u.id).filter((x) => Number(x) !== Number(except)); }
function approverIds(except) {
  return db.prepare("SELECT * FROM users WHERE is_active = 1 AND (tier IN ('purchase_stores','super_admin') OR role = 'admin')").all()
    .filter((u) => Number(u.id) !== Number(except) && mayApproveBase(u)).map((u) => u.id);
}
function notify(userIds, key, title, message) {
  const { insertNotification } = require('../routes/notifications');
  const now = Date.now(); let n = 0;
  for (const uid of new Set([...userIds].map(Number).filter(Boolean))) {
    try { if (insertNotification('order_event', 0, { entity_id: `stores:${key}:${uid}:${now}`, lead_id: null, user_id: uid, due_at: null, title, message })) n++; } catch (_) { /* never block */ }
  }
  return n;
}
function onceKey(key) {
  try { return db.prepare('INSERT OR IGNORE INTO stores_alerts_sent (key, sent_at) VALUES (?, ?)').run(key, Date.now()).changes === 1; } catch (_) { return false; }
}
function partOf(id) { const p = db.prepare('SELECT * FROM spare_parts WHERE id = ?').get(String(id || '')); if (!p) fail(404, 'Item not found'); return p; }
function defaultLocation(p) { return (p && p.location) || rules().locations[0]; }
function checkLocation(loc, p) {
  const l = txt(loc, 60);
  if (!l) return defaultLocation(p);
  const known = [...rules().locations, p && p.location].filter(Boolean);
  const hit = known.find((x) => x.toLowerCase() === l.toLowerCase());
  if (!hit) fail(400, `Unknown store location "${l}". The Super Admin keeps the list in Setup.`);
  return hit;
}

/** Stock per store location, from the ledger. Stock that predates the ledger counts at the item's own location. */
function locationBalances(partId) {
  const p = partOf(partId);
  const def = defaultLocation(p);
  const rows = db.prepare('SELECT COALESCE(location, ?) AS loc, SUM(qty) AS q FROM stock_movements WHERE part_id = ? GROUP BY COALESCE(location, ?)').all(def, p.id, def);
  const map = new Map();
  let ledger = 0;
  for (const r of rows) { map.set(r.loc, (map.get(r.loc) || 0) + num(r.q)); ledger += num(r.q); }
  const implied = num(p.stock_qty) - ledger;
  if (implied) map.set(def, (map.get(def) || 0) + implied);
  return [...map.entries()].map(([location, qty]) => ({ location, qty })).filter((r) => r.qty !== 0).sort((a, b) => a.location.localeCompare(b.location));
}
/** Location for a movement (called by inventory.postMovement before stock moves). */
function movementLocation(part, delta, wantedRaw) {
  const def = defaultLocation(part);
  // A name that is not a configured store (for example a bin label such as "Rack A1" on an issue) is kept on the issue
  // record but does not pick the store; store names are validated where they are chosen (transfer, adjust, GRN, count).
  let wanted = wantedRaw;
  if (wanted) { try { checkLocation(wanted, part); } catch (_) { wanted = null; } }
  if (delta > 0) return wanted ? checkLocation(wanted, part) : def;
  const need = -delta;
  const bal = locationBalances(part.id);
  const at = (l) => num((bal.find((r) => r.location.toLowerCase() === String(l).toLowerCase()) || {}).qty);
  if (wanted) {
    const loc = checkLocation(wanted, part);
    if (at(loc) < need && num(part.stock_qty) >= need) fail(409, `Only ${at(loc)} ${part.unit || ''} of ${part.name} at ${loc}. Take it from another store or transfer it first.`.replace(/\s+of/, ' of'));
    return loc;
  }
  if (at(def) >= need) return def;
  const other = bal.filter((r) => r.qty >= need).sort((a, b) => b.qty - a.qty)[0];
  return other ? other.location : def;
}
const balanceAt = (partId, loc) => num((locationBalances(partId).find((r) => r.location.toLowerCase() === String(loc).toLowerCase()) || {}).qty);

/** Low / out-of-stock notice when a movement takes an item across its reorder level or to zero (called by inventory). */
function stockAlert(partId, before, after) {
  try {
    ensureSchema();
    const p = db.prepare('SELECT id, name, sku, unit, reorder_level FROM spare_parts WHERE id = ?').get(partId);
    if (!p || !(after < before)) return;
    const lvl = num(p.reorder_level);
    if (after <= 0 && before > 0) notify(storesTeam(), `out:${p.id}`, `Out of stock: ${p.name}`, `${p.sku || p.id} is out of stock. Raise a purchase request if it is still needed.`);
    else if (lvl > 0 && after <= lvl && before > lvl) notify(storesTeam(), `low:${p.id}`, `Low stock: ${p.name}`, `${p.sku || p.id}: ${after} ${p.unit || ''} left (reorder level ${lvl}).`.replace(/\s+\(/, ' ('));
  } catch (_) { /* never blocks a movement */ }
}

/* ------------------------------------------------------------------ adjustments (with approval) */

function adjOut(a, nm) {
  const p = db.prepare('SELECT name, sku, unit, stock_qty FROM spare_parts WHERE id = ?').get(a.part_id) || {};
  return { ...a, part_name: p.name || null, sku: p.sku || null, unit: p.unit || null, stock_now: p.stock_qty, requested_by_id: a.requested_by, requested_by: nm.get(a.requested_by) || null, decided_by: nm.get(a.decided_by) || null };
}
function listAdjustments(user, q = {}) {
  guard(user);
  const nm = names();
  const status = ['pending', 'approved', 'rejected'].includes(q.status) ? q.status : null;
  const rows = db.prepare(`SELECT * FROM stock_adjustments ${status ? 'WHERE status = ?' : ''} ORDER BY requested_at DESC LIMIT 200`).all(...(status ? [status] : []));
  return { items: rows.map((a) => ({ ...adjOut(a, nm), can_decide: a.status === 'pending' && mayApproveBase(user) && (Number(a.requested_by) !== Number(user.id) || selfOk(user)) })) };
}
function applyAdjustment(user, a, selfApproved, note) {
  return db.transaction(() => {
    const cur = db.prepare('SELECT status FROM stock_adjustments WHERE id = ?').get(a.id);
    if (cur.status !== 'pending') fail(409, `This adjustment is already ${cur.status}`);
    const after = inv().postMovement(user, a.part_id, a.delta, 'adjustment', { refType: 'stock_adjustment', refId: a.id, notes: a.reason, location: a.location });
    db.prepare("UPDATE stock_adjustments SET status = 'approved', decided_by = ?, decided_at = ?, decision_note = ?, self_approved = ?, balance_after = ? WHERE id = ?")
      .run(user.id, Date.now(), note || null, selfApproved ? 1 : 0, after, a.id);
    return after;
  }).immediate();
}
function requestAdjustment(user, partId, body = {}, opts = {}) {
  // opts.fromSpares: the older spares screen (routes/spares.js checks its own tier and the purchase_inventory edit right).
  if (opts.fromSpares) { ensureSchema(); if (!perm(user, 'purchase_inventory', 'E')) fail(403, 'You cannot change stock'); } else guardEdit(user);
  const p = partOf(partId);
  const delta = Number(body.delta);
  if (!Number.isSafeInteger(delta) || delta === 0) fail(400, 'Enter the change in whole units (for example 5 or -2)');
  const reason = txt(body.reason, 500);
  if (reason.length < 5) fail(400, 'Give the reason for the adjustment (at least 5 characters)');
  const location = checkLocation(body.location, p);
  if (delta < 0 && num(p.stock_qty) + delta < 0) fail(409, `Not enough stock of ${p.name} (in stock ${p.stock_qty})`);
  const clientKey = txt(body.client_key, 80) || null;
  if (clientKey) { const dup = db.prepare('SELECT * FROM stock_adjustments WHERE requested_by = ? AND client_key = ?').get(user.id, clientKey); if (dup) return { adjustment: adjOut(dup, names()), duplicate: true }; }
  const id = nextId('stock_adjustments', 'ADJ-');
  db.prepare('INSERT INTO stock_adjustments (id, part_id, delta, location, reason, requested_by, requested_at, client_key) VALUES (?,?,?,?,?,?,?,?)').run(id, p.id, delta, location, reason, user.id, Date.now(), clientKey);
  audit(user, 'stock_adjustment_requested', 'spare_part', p.id, { adjustment_id: id, delta, reason, location, stock_before: p.stock_qty });
  let a = db.prepare('SELECT * FROM stock_adjustments WHERE id = ?').get(id);
  if (isSuperAdmin(user)) {
    // The Super Admin is the final approver: their own correction applies at once and is audited as approved by them.
    const after = applyAdjustment(user, a, true, 'Super Admin correction');
    audit(user, 'stock_adjusted', 'spare_part', p.id, { adjustment_id: id, delta, reason, location, balance_after: after, approved_by_requester: true });
  } else {
    notify(approverIds(user.id), `adj:${id}`, `Stock adjustment to approve: ${p.name}`, `${delta > 0 ? '+' : ''}${delta} ${p.unit || ''} at ${location}. Reason: ${reason}`);
  }
  a = db.prepare('SELECT * FROM stock_adjustments WHERE id = ?').get(id);
  return { adjustment: adjOut(a, names()) };
}
function decideAdjustment(user, id, body = {}) {
  guard(user);
  const a = db.prepare('SELECT * FROM stock_adjustments WHERE id = ?').get(String(id || ''));
  if (!a) fail(404, 'Adjustment not found');
  if (!mayApproveBase(user)) fail(403, 'You do not have the right to approve stock adjustments');
  const own = checkNotOwn(user, a.requested_by, 'stock adjustment');
  if (a.status !== 'pending') fail(409, `This adjustment is already ${a.status}`);
  const decision = body.decision; const note = txt(body.note, 500);
  if (!['approve', 'reject'].includes(decision)) fail(400, 'Decision must be approve or reject');
  if (decision === 'reject') {
    if (note.length < 5) fail(400, 'Give the reason for rejecting (at least 5 characters)');
    db.prepare("UPDATE stock_adjustments SET status = 'rejected', decided_by = ?, decided_at = ?, decision_note = ?, self_approved = ? WHERE id = ?").run(user.id, Date.now(), note, own ? 1 : 0, a.id);
    audit(user, 'stock_adjustment_rejected', 'spare_part', a.part_id, { adjustment_id: a.id, note, self_approved: own });
  } else {
    const after = applyAdjustment(user, a, own, note);
    audit(user, 'stock_adjusted', 'spare_part', a.part_id, { adjustment_id: a.id, delta: a.delta, reason: a.reason, location: a.location, balance_after: after, approved_by: user.id, self_approved: own });
  }
  notify([a.requested_by].filter((x) => Number(x) !== Number(user.id)), `adj:${a.id}:${decision}`, `Stock adjustment ${decision === 'approve' ? 'approved' : 'rejected'}: ${a.id}`, note || '');
  return { adjustment: adjOut(db.prepare('SELECT * FROM stock_adjustments WHERE id = ?').get(a.id), names()) };
}

/* ------------------------------------------------------------------ transfers */

function transfer(user, body = {}) {
  guardEdit(user);
  const p = partOf(body.part_id);
  const qty = whole(body.qty, 'Transfer quantity');
  const from = checkLocation(body.from_location, p);
  const to = checkLocation(body.to_location, p);
  if (!txt(body.from_location) || !txt(body.to_location)) fail(400, 'Choose both store locations');
  if (from.toLowerCase() === to.toLowerCase()) fail(400, 'Choose two different store locations');
  const clientKey = txt(body.client_key, 80) || null;
  if (clientKey) { const dup = db.prepare('SELECT id FROM stock_transfers WHERE created_by = ? AND client_key = ?').get(user.id, clientKey); if (dup) return { transfer_id: dup.id, duplicate: true, locations: locationBalances(p.id) }; }
  const id = nextId('stock_transfers', 'TRF-');
  const notes = txt(body.notes, 300) || null;
  db.transaction(() => {
    const have = balanceAt(p.id, from);
    if (have < qty) fail(409, `Only ${have} ${p.unit || ''} of ${p.name} at ${from}`.replace(/\s+of/, ' of'));
    inv().postMovement(user, p.id, -qty, 'transfer_out', { refType: 'stock_transfer', refId: id, notes: `To ${to}${notes ? `: ${notes}` : ''}`, location: from });
    inv().postMovement(user, p.id, qty, 'transfer_in', { refType: 'stock_transfer', refId: id, notes: `From ${from}${notes ? `: ${notes}` : ''}`, location: to });
    db.prepare('INSERT INTO stock_transfers (id, part_id, qty, from_location, to_location, notes, created_by, created_at, client_key) VALUES (?,?,?,?,?,?,?,?,?)').run(id, p.id, qty, from, to, notes, user.id, Date.now(), clientKey);
  }).immediate();
  audit(user, 'stock_transferred', 'spare_part', p.id, { transfer_id: id, qty, from, to, notes });
  return { transfer_id: id, locations: locationBalances(p.id) };
}
function listTransfers(user) {
  guard(user);
  const nm = names();
  return { items: db.prepare('SELECT t.*, p.name AS part_name, p.sku FROM stock_transfers t LEFT JOIN spare_parts p ON p.id = t.part_id ORDER BY t.created_at DESC LIMIT 200').all().map((t) => ({ ...t, created_by: nm.get(t.created_by) || null })) };
}
function partLocations(user, partId) { guard(user); const p = partOf(partId); return { part_id: p.id, name: p.name, locations: locationBalances(p.id), all_locations: rules().locations }; }

/* ------------------------------------------------------------------ reconciliation (physical count) */

function recOut(r, user, nm) {
  const lines = db.prepare('SELECT l.*, p.name AS part_name, p.sku, p.unit FROM stock_reconciliation_lines l LEFT JOIN spare_parts p ON p.id = l.part_id WHERE rec_id = ? ORDER BY l.id').all(r.id);
  return { ...r, counted_by_id: r.counted_by, counted_by: nm.get(r.counted_by) || null, decided_by: nm.get(r.decided_by) || null, lines,
    can_decide: r.status === 'submitted' && mayApproveBase(user) && (Number(r.counted_by) !== Number(user.id) || selfOk(user)) };
}
function listReconciliations(user) {
  guard(user);
  const nm = names();
  return { items: db.prepare('SELECT * FROM stock_reconciliations ORDER BY counted_at DESC LIMIT 100').all().map((r) => recOut(r, user, nm)), locations: rules().locations };
}
function createReconciliation(user, body = {}) {
  guardEdit(user);
  const location = txt(body.location, 60);
  if (!location) fail(400, 'Choose the store location that was counted');
  const loc = rules().locations.find((x) => x.toLowerCase() === location.toLowerCase()) || (db.prepare('SELECT location FROM spare_parts WHERE LOWER(location) = LOWER(?) LIMIT 1').get(location) || {}).location;
  if (!loc) fail(400, `Unknown store location "${location}"`);
  const lines = Array.isArray(body.lines) ? body.lines : [];
  if (!lines.length) fail(400, 'Enter the counted quantity of at least one item');
  if (lines.length > 300) fail(400, 'Up to 300 items per count');
  const seen = new Set();
  const clean = lines.map((l, i) => {
    const p = partOf(l.part_id);
    if (seen.has(p.id)) fail(400, `${p.name} is listed twice`);
    seen.add(p.id);
    const counted = Number(l.counted);
    if (!Number.isSafeInteger(counted) || counted < 0) fail(400, `Line ${i + 1}: counted quantity must be a whole number`);
    const system = balanceAt(p.id, loc);
    const variance = counted - system;
    const reason = txt(l.reason, 300);
    if (variance && reason.length < 3) fail(400, `${p.name}: give the reason for the difference of ${variance > 0 ? '+' : ''}${variance}`);
    return { part_id: p.id, system, counted, variance, reason: reason || null };
  });
  const id = nextId('stock_reconciliations', 'REC-'); const now = Date.now();
  const nothing = clean.every((l) => l.variance === 0);
  db.transaction(() => {
    db.prepare('INSERT INTO stock_reconciliations (id, location, status, notes, counted_by, counted_at, decided_at, decision_note) VALUES (?,?,?,?,?,?,?,?)')
      .run(id, loc, nothing ? 'approved' : 'submitted', txt(body.notes, 500) || null, user.id, now, nothing ? now : null, nothing ? 'No differences' : null);
    const ins = db.prepare('INSERT INTO stock_reconciliation_lines (rec_id, part_id, system_qty, counted_qty, variance, reason) VALUES (?,?,?,?,?,?)');
    for (const l of clean) ins.run(id, l.part_id, l.system, l.counted, l.variance, l.reason);
  })();
  audit(user, 'stock_count_submitted', 'stock_reconciliation', id, { location: loc, lines: clean.length, differences: clean.filter((l) => l.variance).map((l) => ({ part_id: l.part_id, system: l.system, counted: l.counted, variance: l.variance })) });
  if (!nothing) notify(approverIds(user.id), `rec:${id}`, `Stock count to approve: ${loc}`, `${clean.filter((l) => l.variance).length} item(s) differ from the system stock.`);
  return recOut(db.prepare('SELECT * FROM stock_reconciliations WHERE id = ?').get(id), user, names());
}
function decideReconciliation(user, id, body = {}) {
  guard(user);
  const r = db.prepare('SELECT * FROM stock_reconciliations WHERE id = ?').get(String(id || ''));
  if (!r) fail(404, 'Stock count not found');
  if (!mayApproveBase(user)) fail(403, 'You do not have the right to approve stock counts');
  const own = checkNotOwn(user, r.counted_by, 'stock count');
  if (r.status !== 'submitted') fail(409, `This stock count is already ${r.status}`);
  const decision = body.decision; const note = txt(body.note, 500);
  if (!['approve', 'reject'].includes(decision)) fail(400, 'Decision must be approve or reject');
  if (decision === 'reject' && note.length < 5) fail(400, 'Give the reason for rejecting (at least 5 characters)');
  const lines = db.prepare('SELECT * FROM stock_reconciliation_lines WHERE rec_id = ?').all(r.id);
  db.transaction(() => {
    if (decision === 'approve') {
      for (const l of lines) {
        if (!l.variance) continue;
        const now = balanceAt(l.part_id, r.location);
        if (now !== num(l.system_qty)) fail(409, `Stock of ${l.part_id} at ${r.location} moved since the count (${l.system_qty} then, ${now} now). Count it again.`);
        inv().postMovement(user, l.part_id, l.variance, 'reconciliation', { refType: 'stock_reconciliation', refId: r.id, notes: l.reason || 'Physical count', location: r.location });
      }
    }
    db.prepare('UPDATE stock_reconciliations SET status = ?, decided_by = ?, decided_at = ?, decision_note = ?, self_approved = ? WHERE id = ?')
      .run(decision === 'approve' ? 'approved' : 'rejected', user.id, Date.now(), note || null, own ? 1 : 0, r.id);
  }).immediate();
  audit(user, decision === 'approve' ? 'stock_count_approved' : 'stock_count_rejected', 'stock_reconciliation', r.id, { location: r.location, note: note || null, self_approved: own, posted: decision === 'approve' ? lines.filter((l) => l.variance).map((l) => ({ part_id: l.part_id, variance: l.variance })) : [] });
  notify([r.counted_by].filter((x) => Number(x) !== Number(user.id)), `rec:${r.id}:${decision}`, `Stock count ${decision === 'approve' ? 'approved' : 'rejected'}: ${r.id}`, note || '');
  return recOut(db.prepare('SELECT * FROM stock_reconciliations WHERE id = ?').get(r.id), user, names());
}

/* ------------------------------------------------------------------ GRN discrepancies and vendor bills */

function listDiscrepancies(user, q = {}) {
  guard(user);
  const nm = names();
  const status = ['open', 'resolved'].includes(q.status) ? q.status : null;
  const rows = db.prepare(`SELECT d.*, p.vendor_id, v.name AS vendor_name FROM grn_discrepancies d LEFT JOIN purchase_orders p ON p.id = d.po_id LEFT JOIN vendors v ON v.id = p.vendor_id
    ${status ? 'WHERE d.status = ?' : ''} ORDER BY d.created_at DESC LIMIT 300`).all(...(status ? [status] : []));
  return { items: rows.map((d) => ({ ...d, resolution_label: RESOLUTIONS[d.resolution] || null, resolved_by: nm.get(d.resolved_by) || null, created_by: nm.get(d.created_by) || null })), resolutions: RESOLUTIONS };
}
function resolveDiscrepancy(user, id, body = {}) {
  guardEdit(user);
  const d = db.prepare('SELECT * FROM grn_discrepancies WHERE id = ?').get(Number(id));
  if (!d) fail(404, 'Discrepancy not found');
  if (d.status !== 'open') fail(409, 'This discrepancy is already resolved');
  if (!RESOLUTIONS[body.resolution]) fail(400, 'Choose how it was resolved: return to vendor, replacement due, credit note or write off');
  const note = txt(body.note, 500);
  if (note.length < 5) fail(400, 'Add a note (at least 5 characters), for example the debit note or credit note number');
  db.transaction(() => {
    // Credit note / write off: the quantity is no longer due from the vendor, so the PO line can close.
    // 12 Dec 2026: an "excess" (delivered above the order, purchase-panel-v2.js) was never due, so it never shortens the PO.
    if (['credit_note', 'write_off'].includes(body.resolution) && d.po_line_id && d.kind !== 'excess') {
      const l = db.prepare('SELECT qty, accepted_qty FROM purchase_order_lines WHERE id = ?').get(d.po_line_id);
      if (l) db.prepare('UPDATE purchase_order_lines SET qty = MAX(?, qty - ?) WHERE id = ?').run(num(l.accepted_qty), num(d.qty), d.po_line_id);
      if (d.po_id) {
        const open = db.prepare('SELECT COUNT(*) AS n FROM purchase_order_lines WHERE po_id = ? AND accepted_qty < qty').get(d.po_id).n;
        if (!open) db.prepare("UPDATE purchase_orders SET status = 'received', updated_at = ? WHERE id = ? AND status IN ('sent','partly_received')").run(Date.now(), d.po_id);
      }
    }
    db.prepare("UPDATE grn_discrepancies SET status = 'resolved', resolution = ?, resolution_note = ?, resolved_by = ?, resolved_at = ? WHERE id = ?").run(body.resolution, note, user.id, Date.now(), d.id);
  })();
  audit(user, 'grn_discrepancy_resolved', 'goods_receipt', d.grn_id, { discrepancy_id: d.id, kind: d.kind, qty: d.qty, resolution: body.resolution, note });
  return listDiscrepancies(user, {});
}
function recordBill(user, grnId, body = {}) {
  guard(user);
  if (!mayFin(user, 'E')) fail(403, 'Recording vendor bills needs the vendor financial right');
  const g = db.prepare('SELECT * FROM goods_receipts WHERE id = ?').get(String(grnId || ''));
  if (!g) fail(404, 'Goods receipt not found');
  const billNo = txt(body.bill_no, 60);
  if (billNo.length < 2) fail(400, 'Enter the vendor bill number');
  const billDate = dateMs(body.bill_date);
  if (Number.isNaN(billDate)) fail(400, 'Bill date is not valid');
  const amount = body.amount === undefined || body.amount === '' ? null : Number(body.amount);
  if (amount !== null && (!Number.isFinite(amount) || amount < 0)) fail(400, 'Bill amount must be a positive number');
  db.prepare('UPDATE goods_receipts SET bill_no = ?, bill_date = ?, bill_amount = ?, bill_recorded_by = ?, bill_recorded_at = ? WHERE id = ?').run(billNo, billDate, amount, user.id, Date.now(), g.id);
  audit(user, 'vendor_bill_recorded', 'goods_receipt', g.id, { before: { bill_no: g.bill_no, bill_amount: g.bill_amount }, after: { bill_no: billNo, bill_amount: amount } });
  return { grn_id: g.id, bill_no: billNo, bill_date: billDate, amount };
}

/* ------------------------------------------------------------------ vendors (detail, financial fields) */

const FIN_FIELDS = ['payment_terms', 'bank_name', 'bank_account', 'bank_ifsc'];
function stripVendor(v, user) {
  if (!v) return v;
  const out = { ...v };
  if (!mayFin(user, 'V')) for (const k of FIN_FIELDS) delete out[k];
  return out;
}
/** Financial vendor fields from a body; refused without the vendor financial edit right. */
function vendorFinFields(user, body = {}) {
  const given = FIN_FIELDS.filter((k) => body[k] !== undefined);
  if (!given.length) return {};
  if (!mayFin(user, 'E')) fail(403, 'Bank details and payment terms need the vendor financial right');
  const out = {};
  if (body.payment_terms !== undefined) out.payment_terms = txt(body.payment_terms, 200) || null;
  if (body.bank_name !== undefined) out.bank_name = txt(body.bank_name, 100) || null;
  if (body.bank_account !== undefined) { const a = txt(body.bank_account, 30).replace(/\s/g, ''); if (a && !/^[0-9]{6,20}$/.test(a)) fail(400, 'Bank account number must be 6 to 20 digits'); out.bank_account = a || null; }
  if (body.bank_ifsc !== undefined) { const f = txt(body.bank_ifsc, 11).toUpperCase(); if (f && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(f)) fail(400, 'IFSC must be 11 characters (for example HDFC0001234)'); out.bank_ifsc = f || null; }
  return out;
}
function vendorDetail(user, id) {
  guard(user);
  const v = db.prepare('SELECT * FROM vendors WHERE id = ?').get(String(id || ''));
  if (!v) fail(404, 'Vendor not found');
  const price = pp().mayPrice(user);
  const pos = db.prepare('SELECT id, status, created_at, expected_date, sent_at FROM purchase_orders WHERE vendor_id = ? ORDER BY created_at DESC LIMIT 100').all(v.id).map((p) => {
    const lines = db.prepare('SELECT qty, accepted_qty, unit_price, tax_pct FROM purchase_order_lines WHERE po_id = ?').all(p.id);
    const out = { ...p, lines: lines.length, qty: lines.reduce((s, l) => s + num(l.qty), 0), accepted: lines.reduce((s, l) => s + num(l.accepted_qty), 0) };
    if (price) out.value = Math.round(lines.reduce((s, l) => s + num(l.unit_price) * num(l.qty) * (1 + num(l.tax_pct) / 100), 0) * 100) / 100;
    return out;
  });
  const disc = db.prepare("SELECT COUNT(*) AS n FROM grn_discrepancies d JOIN purchase_orders p ON p.id = d.po_id WHERE p.vendor_id = ?").get(v.id).n;
  return { vendor: stripVendor(v, user), purchase_history: pos, discrepancies: disc, documents: docsOf('vendor', v.id), can_see_financials: mayFin(user, 'V'), can_edit_financials: mayFin(user, 'E') };
}

/* ------------------------------------------------------------------ documents */

function uploadRoot() {
  if (process.env.NODE_ENV === 'test' && process.env.TEST_TEMP_ROOT && !process.env.UPLOAD_DIR) return path.join(process.env.TEST_TEMP_ROOT, 'uploads', 'stores');
  return require('../config/uploads').uploadPath('stores');
}
function refExists(refType, refId) {
  const t = { vendor: 'vendors', pr: 'purchase_requests', po: 'purchase_orders', grn: 'goods_receipts' }[refType];
  return !!db.prepare(`SELECT 1 FROM ${t} WHERE id = ?`).get(String(refId || ''));
}
function docsOf(refType, refId) {
  const nm = names();
  return db.prepare('SELECT id, title, original_name, uploaded_by, uploaded_at FROM stores_documents WHERE ref_type = ? AND ref_id = ? ORDER BY uploaded_at DESC').all(refType, String(refId)).map((d) => ({ ...d, uploaded_by: nm.get(d.uploaded_by) || null }));
}
function addDocument(user, body = {}, file) {
  guardEdit(user);
  const refType = body.ref_type; const refId = txt(body.ref_id, 40);
  if (!DOC_REFS.includes(refType)) fail(400, 'Attach the file to a vendor, purchase request, purchase order or goods receipt');
  if (!refExists(refType, refId)) fail(404, 'Record not found');
  if (!file) fail(400, 'Choose the file to upload');
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (!UPLOAD_EXTS.includes(ext)) fail(400, 'File type not allowed. Use PDF, PNG, JPG, Word, Excel, CSV or TXT');
  const dir = path.join(uploadRoot(), refType, refId.replace(/[^A-Za-z0-9_-]/g, '_'));
  fs.mkdirSync(dir, { recursive: true });
  const stored = `${Date.now()}-${String(file.originalname).replace(/[^a-zA-Z0-9.\-_]/g, '_')}`;
  fs.writeFileSync(path.join(dir, stored), file.buffer);
  const title = txt(body.title, 150) || String(file.originalname).slice(0, 150);
  const info = db.prepare('INSERT INTO stores_documents (ref_type, ref_id, title, file_path, original_name, uploaded_by, uploaded_at) VALUES (?,?,?,?,?,?,?)')
    .run(refType, refId, title, path.join(refType, refId.replace(/[^A-Za-z0-9_-]/g, '_'), stored), String(file.originalname).slice(0, 200), user.id, Date.now());
  audit(user, 'stores_document_uploaded', refType, refId, { document_id: info.lastInsertRowid, title });
  return { document_id: info.lastInsertRowid, documents: docsOf(refType, refId) };
}
function documentFile(user, id) {
  guard(user);
  const d = db.prepare('SELECT * FROM stores_documents WHERE id = ?').get(Number(id));
  if (!d) fail(404, 'Document not found');
  const root = path.resolve(uploadRoot());
  const full = path.resolve(root, d.file_path);
  if (!full.startsWith(root + path.sep) || !fs.existsSync(full)) fail(404, 'File not found');
  return { path: full, name: d.original_name || 'file' };
}

/* ------------------------------------------------------------------ dashboard */

const MR_STATUS_LABEL = { submitted: 'Submitted', under_review: 'Under review', available: 'Available', partially_issued: 'Partially issued', issued: 'Issued', purchase_required: 'Purchase required', rejected: 'Rejected', completed: 'Completed' };
const PO_STATUS_LABEL = { draft: 'Draft', submitted: 'Waiting for approval', approved: 'Approved', rejected: 'Rejected', sent: 'Released to vendor', partly_received: 'Partly received', received: 'Received', cancelled: 'Cancelled' };
const CARDS = [
  ['total_mrs', 'Total material requests'], ['mr_new', 'New, awaiting review'], ['mr_approved', 'Approved'], ['mr_purchase', 'Waiting for purchase'],
  ['po_pending', 'POs pending approval'], ['po_released', 'POs released'], ['po_awaiting', 'Goods awaiting receipt'], ['received', 'Received'],
  ['low_stock', 'Low stock'], ['out_of_stock', 'Out of stock'], ['issues_pending', 'Issues pending'], ['spare_requests', 'Spare-part requests'],
  ['vendor_bills', 'Pending vendor bills'],
];

function filtersOf(q = {}) {
  const from = dateMs(q.from); const to = dateMs(q.to);
  return {
    from: Number.isFinite(from) ? from : null, to: Number.isFinite(to) ? to + DAY - 1 : null,
    vendor: txt(q.vendor, 40) || null, category: txt(q.category, 60) || null, mr_status: MR_STATUS_LABEL[q.mr_status] ? q.mr_status : null,
    po_status: PO_STATUS_LABEL[q.po_status] ? q.po_status : null, location: txt(q.location, 60) || null,
  };
}
const inRange = (f, at) => (!f.from || num(at) >= f.from) && (!f.to || num(at) <= f.to);
const lc = (v) => String(v || '').toLowerCase();

function dashboardData(user, f) {
  const parts = db.prepare('SELECT id, name, sku, unit, stock_qty, reorder_level, category, location, vendor_id FROM spare_parts ORDER BY name').all();
  const partById = new Map(parts.map((p) => [p.id, p]));
  const partOk = (pid) => { const p = partById.get(pid); if (!f.category && !f.location) return true; if (!p) return false; return (!f.category || lc(p.category) === lc(f.category)) && (!f.location || lc(p.location || rules().locations[0]) === lc(f.location)); };
  let mrs = [];
  try { mrs = db.prepare('SELECT * FROM material_requests ORDER BY created_at DESC').all(); } catch (_) { mrs = []; }
  const mrLines = new Map();
  try { for (const l of db.prepare('SELECT * FROM material_request_lines').all()) { if (!mrLines.has(l.mr_id)) mrLines.set(l.mr_id, []); mrLines.get(l.mr_id).push(l); } } catch (_) { /* none */ }
  mrs = mrs.filter((m) => inRange(f, m.created_at) && (!f.mr_status || m.status === f.mr_status) && ((!f.category && !f.location) || (mrLines.get(m.id) || []).some((l) => partOk(l.part_id))));
  const nm = names();
  let pos = db.prepare('SELECT p.*, v.name AS vendor_name FROM purchase_orders p LEFT JOIN vendors v ON v.id = p.vendor_id ORDER BY p.created_at DESC').all();
  const poParts = new Map();
  for (const l of db.prepare('SELECT po_id, part_id FROM purchase_order_lines').all()) { if (!poParts.has(l.po_id)) poParts.set(l.po_id, []); poParts.get(l.po_id).push(l.part_id); }
  pos = pos.filter((p) => inRange(f, p.created_at) && (!f.vendor || p.vendor_id === f.vendor) && (!f.po_status || p.status === f.po_status) && ((!f.category && !f.location) || (poParts.get(p.id) || []).some(partOk)));
  const stockParts = parts.filter((p) => partOk(p.id) && (!f.vendor || p.vendor_id === f.vendor));
  const spares = db.prepare(`SELECT r.*, p.name AS part_name, p.sku FROM spare_part_requests r LEFT JOIN spare_parts p ON p.id = r.part_id WHERE r.status IN ('pending','approved') ORDER BY r.created_at DESC`).all()
    .filter((r) => inRange(f, r.created_at) && partOk(r.part_id));
  const issueLines = [];
  for (const m of mrs) for (const l of mrLines.get(m.id) || []) if (['available', 'partially_issued'].includes(l.status) && num(l.qty_approved) > num(l.qty_issued) && partOk(l.part_id)) issueLines.push({ m, l });
  const grns = db.prepare('SELECT g.*, p.vendor_id, v.name AS vendor_name FROM goods_receipts g LEFT JOIN purchase_orders p ON p.id = g.po_id LEFT JOIN vendors v ON v.id = p.vendor_id ORDER BY g.received_at DESC').all()
    .filter((g) => inRange(f, g.received_at) && (!f.vendor || g.vendor_id === f.vendor || (!g.vendor_id && false)));

  const mrRow = (m) => ({ type: 'mr', id: m.id, title: `${m.id}${m.order_id ? ` · order ${m.order_id}` : ''}`, sub: `${m.department || ''} · ${(mrLines.get(m.id) || []).length} line(s) · ${nm.get(m.requested_by) || ''}`, status: MR_STATUS_LABEL[m.status] || m.status, priority: m.priority || null, date: m.created_at, due: m.required_by || null });
  const poRow = (p) => ({ type: 'po', id: p.id, title: `${p.id} · ${p.vendor_name || p.vendor_id}`, sub: `${(poParts.get(p.id) || []).length} line(s)${p.expected_date ? ` · expected ${new Date(p.expected_date).toLocaleDateString('en-IN')}` : ''}`, status: PO_STATUS_LABEL[p.status] || p.status, date: p.created_at, due: p.expected_date || null, late: ['sent', 'partly_received'].includes(p.status) && p.expected_date && p.expected_date < Date.now() });
  const partRow = (p) => ({ type: 'part', id: p.id, title: `${p.name}${p.sku ? ` (${p.sku})` : ''}`, sub: `${p.category || 'No category'} · ${p.location || rules().locations[0]}`, status: `${p.stock_qty} ${p.unit || ''} in stock${num(p.reorder_level) ? `, reorder at ${p.reorder_level}` : ''}`.trim(), date: null });
  const lists = {
    total_mrs: mrs.map(mrRow),
    mr_new: mrs.filter((m) => ['submitted', 'under_review'].includes(m.status)).map(mrRow),
    mr_approved: mrs.filter((m) => ['available', 'partially_issued'].includes(m.status)).map(mrRow),
    mr_purchase: mrs.filter((m) => m.status === 'purchase_required').map(mrRow),
    po_pending: pos.filter((p) => p.status === 'submitted').map(poRow),
    po_released: pos.filter((p) => ['sent', 'partly_received', 'received'].includes(p.status)).map(poRow),
    po_awaiting: pos.filter((p) => ['sent', 'partly_received'].includes(p.status)).map(poRow),
    received: grns.map((g) => ({ type: 'grn', id: g.id, title: `${g.id} · ${g.po_id}`, sub: `${g.vendor_name || ''}${g.reference ? ` · ${g.reference}` : ''}`, status: g.inspection_status === 'pending' ? 'Waiting for inspection' : 'Received', date: g.received_at })),
    low_stock: stockParts.filter((p) => num(p.reorder_level) > 0 && num(p.stock_qty) > 0 && num(p.stock_qty) <= num(p.reorder_level)).map(partRow),
    out_of_stock: stockParts.filter((p) => num(p.stock_qty) <= 0).map(partRow),
    issues_pending: [
      ...issueLines.map(({ m, l }) => ({ type: 'mr', id: m.id, title: `${m.id} · ${l.description}`, sub: `${num(l.qty_approved) - num(l.qty_issued)} ${l.unit || ''} approved, not issued`, status: MR_STATUS_LABEL[m.status] || m.status, date: m.created_at })),
      ...spares.filter((r) => r.status === 'approved').map((r) => ({ type: 'spare', id: r.id, title: `${r.id} · ${r.part_name || r.part_id}`, sub: `${r.qty} approved for dispatch`, status: 'Approved', date: r.created_at })),
    ],
    spare_requests: spares.map((r) => ({ type: 'spare', id: r.id, title: `${r.id} · ${r.part_name || r.part_id}`, sub: `${r.qty} · ${r.service_complaint_id ? `ticket ${r.service_complaint_id}` : r.machine_id ? `machine ${r.machine_id}` : r.order_id ? `order ${r.order_id}` : 'no ticket'} · ${nm.get(r.requested_by) || ''}`, status: r.status === 'pending' ? 'Waiting for approval' : 'Approved', date: r.created_at })),
  };
  if (mayFin(user, 'V')) lists.vendor_bills = grns.filter((g) => !g.bill_no && g.inspection_status !== 'pending').map((g) => ({ type: 'grn', id: g.id, title: `${g.id} · ${g.po_id}`, sub: g.vendor_name || '', status: 'Bill not recorded', date: g.received_at }));
  return lists;
}

function dashboard(user, q = {}) {
  guard(user);
  const f = filtersOf(q);
  const lists = dashboardData(user, f);
  const cards = CARDS.filter(([k]) => lists[k]).map(([key, label]) => ({ key, label, count: lists[key].length }));
  const card = lists[q.card] ? q.card : null;
  return {
    cards, card, items: card ? lists[card].slice(0, 300) : [], filters: f,
    filter_options: {
      vendors: db.prepare('SELECT id, name FROM vendors ORDER BY name').all(),
      categories: db.prepare("SELECT DISTINCT category FROM spare_parts WHERE category IS NOT NULL AND category != '' ORDER BY category").all().map((r) => r.category),
      locations: [...new Set([...rules().locations, ...db.prepare("SELECT DISTINCT location FROM spare_parts WHERE location IS NOT NULL AND location != ''").all().map((r) => r.location)])],
      mr_statuses: MR_STATUS_LABEL, po_statuses: PO_STATUS_LABEL,
    },
    can_edit: mayEdit(user), can_approve: mayApproveBase(user), can_see_financials: mayFin(user, 'V'), can_valuation: mayValuation(user), can_export: mayExport(user),
    rules: rules(),
  };
}

/* ------------------------------------------------------------------ reports */

const REPORTS = {
  stock: 'Current stock', low_stock: 'Low stock', out_of_stock: 'Out of stock', movements: 'Stock movements', received: 'Goods received',
  issued: 'Material issued', returned: 'Returns', pending_mrs: 'Pending material requests', pos: 'Purchase orders', vendor_purchases: 'Vendor-wise purchases',
  rejected_damaged: 'Rejected / damaged goods', spare_usage: 'Spare-part usage', valuation: 'Stock valuation',
};
const fmtDate = (ms) => (ms ? new Date(Number(ms)).toISOString().slice(0, 10) : '');

function report(user, kind, q = {}) {
  guard(user);
  if (!REPORTS[kind]) fail(400, 'Unknown report');
  if (kind === 'valuation' && !mayValuation(user)) fail(403, 'Stock valuation needs the valuation right (Super Admin, Roles & access)');
  const f = filtersOf(q);
  const nm = names(); const price = pp().mayPrice(user);
  const reserved = inv().reservedMap();
  const parts = db.prepare('SELECT * FROM spare_parts ORDER BY name').all()
    .filter((p) => (!f.category || lc(p.category) === lc(f.category)) && (!f.location || lc(p.location || rules().locations[0]) === lc(f.location)) && (!f.vendor || p.vendor_id === f.vendor));
  const partIds = new Set(parts.map((p) => p.id));
  const partName = new Map(db.prepare('SELECT id, name, sku FROM spare_parts').all().map((p) => [p.id, p]));
  const stockRow = (p) => [p.sku || p.id, p.name, p.category || '', p.location || rules().locations[0], p.unit || '', num(p.stock_qty), reserved.get(p.id) || 0, Math.max(num(p.stock_qty) - (reserved.get(p.id) || 0), 0), num(p.reorder_level), p.min_level == null ? '' : p.min_level, p.max_level == null ? '' : p.max_level];
  const stockCols = ['Code', 'Item', 'Category', 'Location', 'Unit', 'Stock', 'Reserved', 'Available', 'Reorder level', 'Min', 'Max'];
  let columns; let rows;
  const mvRows = (types) => db.prepare(`SELECT * FROM stock_movements ${types ? `WHERE type IN (${types.map(() => '?').join(',')})` : ''} ORDER BY created_at DESC, id DESC LIMIT 5000`).all(...(types || []))
    .filter((m) => inRange(f, m.created_at) && partIds.has(m.part_id));
  switch (kind) {
    case 'stock': columns = stockCols; rows = parts.map(stockRow); break;
    case 'low_stock': columns = stockCols; rows = parts.filter((p) => num(p.reorder_level) > 0 && num(p.stock_qty) > 0 && num(p.stock_qty) <= num(p.reorder_level)).map(stockRow); break;
    case 'out_of_stock': columns = stockCols; rows = parts.filter((p) => num(p.stock_qty) <= 0).map(stockRow); break;
    case 'movements': case 'issued': case 'returned':
      columns = ['Date', 'Code', 'Item', 'Type', 'Qty', 'Balance after', 'Location', 'Batch', 'Reference', 'Notes', 'By'];
      rows = mvRows(kind === 'issued' ? ['issue', 'spare_dispatch'] : kind === 'returned' ? ['return'] : null)
        .map((m) => [fmtDate(m.created_at), (partName.get(m.part_id) || {}).sku || m.part_id, (partName.get(m.part_id) || {}).name || '', m.type, m.qty, m.balance_after, m.location || '', m.batch || '', [m.ref_type, m.ref_id].filter(Boolean).join(' '), m.notes || '', nm.get(m.created_by) || '']);
      break;
    case 'received':
      columns = ['Date', 'GRN', 'PO', 'Vendor', 'Item', 'Received', 'Accepted', 'Rejected', 'Damaged', 'Batch / serial', 'Inspection'];
      rows = db.prepare(`SELECT g.id, g.po_id, g.received_at, g.inspection_status, v.name AS vendor_name, p.vendor_id, l.received, l.accepted, l.rejected, l.damaged, l.batch, l.serial, l.status, pl.description, pl.part_id
        FROM goods_receipt_lines l JOIN goods_receipts g ON g.id = l.grn_id LEFT JOIN purchase_orders p ON p.id = g.po_id LEFT JOIN vendors v ON v.id = p.vendor_id LEFT JOIN purchase_order_lines pl ON pl.id = l.po_line_id ORDER BY g.received_at DESC`).all()
        .filter((r) => inRange(f, r.received_at) && (!f.vendor || r.vendor_id === f.vendor) && (!r.part_id || partIds.has(r.part_id) || (!f.category && !f.location)))
        .map((r) => [fmtDate(r.received_at), r.id, r.po_id, r.vendor_name || '', r.description || '', r.received, r.accepted, r.rejected, r.damaged || 0, [r.batch, r.serial].filter(Boolean).join(' / '), r.status === 'pending_inspection' ? 'Pending' : 'Done']);
      break;
    case 'pending_mrs': {
      columns = ['MR', 'Order', 'Department', 'Item', 'Requested', 'Approved', 'Issued', 'Pending', 'To purchase', 'Status', 'Required by', 'Requester'];
      let lines = [];
      try { lines = db.prepare(`SELECT l.*, m.order_id, m.department, m.required_by, m.requested_by, m.created_at, m.status AS mr_status FROM material_request_lines l JOIN material_requests m ON m.id = l.mr_id
        WHERE m.status NOT IN ('completed','rejected','issued') AND l.status NOT IN ('issued','rejected') ORDER BY m.created_at`).all(); } catch (_) { lines = []; }
      rows = lines.filter((l) => inRange(f, l.created_at) && (!l.part_id || partIds.has(l.part_id) || (!f.category && !f.location)) && (!f.mr_status || l.mr_status === f.mr_status))
        .map((l) => [l.mr_id, l.order_id || '', l.department || '', l.description, l.qty_requested, l.qty_approved, l.qty_issued, Math.max(num(l.qty_requested) - num(l.qty_issued), 0), l.qty_purchase, MR_STATUS_LABEL[l.mr_status] || l.mr_status, fmtDate(l.required_by), nm.get(l.requested_by) || '']);
      break;
    }
    case 'pos': {
      columns = ['PO', 'Date', 'Vendor', 'Status', 'Lines', 'Ordered', 'Accepted', 'Expected', 'Late', ...(price ? ['Value incl. tax'] : [])];
      rows = db.prepare('SELECT p.*, v.name AS vendor_name FROM purchase_orders p LEFT JOIN vendors v ON v.id = p.vendor_id ORDER BY p.created_at DESC').all()
        .filter((p) => inRange(f, p.created_at) && (!f.vendor || p.vendor_id === f.vendor) && (!f.po_status || p.status === f.po_status))
        .map((p) => {
          const ls = db.prepare('SELECT qty, accepted_qty, unit_price, tax_pct FROM purchase_order_lines WHERE po_id = ?').all(p.id);
          const late = ['sent', 'partly_received'].includes(p.status) && p.expected_date && p.expected_date < Date.now();
          return [p.id, fmtDate(p.created_at), p.vendor_name || p.vendor_id, PO_STATUS_LABEL[p.status] || p.status, ls.length, ls.reduce((s, l) => s + num(l.qty), 0), ls.reduce((s, l) => s + num(l.accepted_qty), 0), fmtDate(p.expected_date), late ? 'Yes' : '',
            ...(price ? [Math.round(ls.reduce((s, l) => s + num(l.unit_price) * num(l.qty) * (1 + num(l.tax_pct) / 100), 0) * 100) / 100] : [])];
        });
      break;
    }
    case 'vendor_purchases': {
      columns = ['Vendor', 'POs', 'Qty ordered', 'Qty accepted', 'Rejected / damaged', ...(price ? ['Value incl. tax'] : [])];
      const vs = db.prepare('SELECT id, name FROM vendors ORDER BY name').all().filter((v) => !f.vendor || v.id === f.vendor);
      rows = vs.map((v) => {
        const ps = db.prepare("SELECT id, created_at FROM purchase_orders WHERE vendor_id = ? AND status NOT IN ('cancelled','rejected','draft')").all(v.id).filter((p) => inRange(f, p.created_at));
        let qty = 0; let acc = 0; let val = 0;
        for (const p of ps) for (const l of db.prepare('SELECT qty, accepted_qty, unit_price, tax_pct FROM purchase_order_lines WHERE po_id = ?').all(p.id)) { qty += num(l.qty); acc += num(l.accepted_qty); val += num(l.unit_price) * num(l.qty) * (1 + num(l.tax_pct) / 100); }
        const bad = ps.length ? num(db.prepare(`SELECT SUM(qty) AS q FROM grn_discrepancies WHERE kind IN ('rejected','damaged') AND po_id IN (${ps.map(() => '?').join(',')})`).get(...ps.map((p) => p.id)).q) : 0;
        return [v.name, ps.length, qty, acc, bad, ...(price ? [Math.round(val * 100) / 100] : [])];
      }).filter((r) => r[1] > 0);
      break;
    }
    case 'rejected_damaged':
      columns = ['Date', 'GRN', 'PO', 'Vendor', 'Item', 'Kind', 'Qty', 'Remarks', 'Status', 'Resolution'];
      rows = listDiscrepancies(user, {}).items.filter((d) => inRange(f, d.created_at) && (!f.vendor || d.vendor_id === f.vendor))
        .map((d) => [fmtDate(d.created_at), d.grn_id, d.po_id || '', d.vendor_name || '', d.description || '', d.kind, d.qty, d.remarks || '', d.status, d.resolution_label || '']);
      break;
    case 'spare_usage':
      columns = ['Date', 'Request', 'Code', 'Part', 'Qty', 'Ticket', 'Machine', 'Order', 'Requested by', 'Status'];
      rows = db.prepare("SELECT * FROM spare_part_requests WHERE status IN ('dispatched','approved') ORDER BY created_at DESC").all()
        .filter((r) => inRange(f, r.created_at) && partIds.has(r.part_id))
        .map((r) => [fmtDate(r.created_at), r.id, (partName.get(r.part_id) || {}).sku || r.part_id, (partName.get(r.part_id) || {}).name || '', r.qty, r.service_complaint_id || '', r.machine_id || '', r.order_id || '', nm.get(r.requested_by) || '', r.status]);
      break;
    case 'valuation': {
      columns = ['Code', 'Item', 'Category', 'Location', 'Stock', 'Unit cost', 'Value'];
      const lastPrice = db.prepare("SELECT pl.unit_price FROM purchase_order_lines pl JOIN purchase_orders p ON p.id = pl.po_id WHERE pl.part_id = ? AND pl.unit_price > 0 AND p.status NOT IN ('cancelled','rejected') ORDER BY p.created_at DESC LIMIT 1");
      rows = parts.filter((p) => num(p.stock_qty) > 0).map((p) => {
        const lp = lastPrice.get(p.id);
        const cost = lp ? num(lp.unit_price) : num(p.supplier_cost);
        return [p.sku || p.id, p.name, p.category || '', p.location || rules().locations[0], num(p.stock_qty), cost, Math.round(cost * num(p.stock_qty) * 100) / 100];
      });
      rows.push(['', 'Total', '', '', rows.reduce((s, r) => s + r[4], 0), '', Math.round(rows.reduce((s, r) => s + r[6], 0) * 100) / 100]);
      break;
    }
    default: fail(400, 'Unknown report');
  }
  return { kind, label: REPORTS[kind], columns, rows, filters: f, reports: Object.fromEntries(Object.entries(REPORTS).filter(([k]) => k !== 'valuation' || mayValuation(user))), can_export: mayExport(user) };
}
function reportCsv(user, kind, q = {}) {
  if (!mayExport(user)) fail(403, 'Exporting needs the export right on Purchase and Inventory');
  const r = report(user, kind, q);
  const cell = (v) => { let s = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = [r.columns, ...r.rows].map((row) => row.map(cell).join(',')).join('\r\n');
  audit(user, 'stores_report_exported', 'report', kind, { rows: r.rows.length, filters: r.filters });
  return { filename: `${kind}-${new Date().toISOString().slice(0, 10)}.csv`, csv };
}

/* ------------------------------------------------------------------ sweep */

function runStoresSweep(now = Date.now()) {
  ensureSchema();
  let sent = 0;
  const day = Math.floor(now / DAY);
  const late = db.prepare("SELECT p.*, v.name AS vendor_name FROM purchase_orders p LEFT JOIN vendors v ON v.id = p.vendor_id WHERE p.status IN ('sent','partly_received') AND p.expected_date IS NOT NULL AND p.expected_date < ?").all(now);
  for (const p of late) {
    if (!onceKey(`overdue:${p.id}:${day}`)) continue;
    const days = Math.max(1, Math.floor((now - p.expected_date) / DAY));
    sent += notify([p.created_by, ...storesTeam()], `overdue:${p.id}`, `Delivery overdue: ${p.id}`, `${p.vendor_name || 'Vendor'}: expected ${new Date(p.expected_date).toLocaleDateString('en-IN')}, ${days} day(s) late.`);
  }
  return { overdue: late.length, sent };
}

module.exports = {
  ensureSchema, movementLocation, rules, saveRules, selfOk, checkNotOwn, mayFin, mayValuation, stripVendor, vendorFinFields, vendorDetail,
  listAdjustments, requestAdjustment, decideAdjustment, transfer, listTransfers, partLocations, locationBalances, checkLocation,
  listReconciliations, createReconciliation, decideReconciliation, listDiscrepancies, resolveDiscrepancy, recordBill,
  addDocument, documentFile, docsOf, dashboard, report, reportCsv, runStoresSweep, stockAlert, storesTeam, notify, RESOLUTIONS, REPORTS,
};
