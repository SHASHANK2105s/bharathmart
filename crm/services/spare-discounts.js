'use strict';

const db = require('../db');

const POLICY_KEY = 'spare_discount_policy';
const DEFAULT_POLICY = Object.freeze({
  engineer_max_pct: 3,
  state_head_max_pct: 6,
  super_admin_max_pct: 100,
});

let ready = false;
function ensureSchema() {
  if (ready) return;
  const partColumns = db.prepare('PRAGMA table_info(spare_parts)').all().map((c) => c.name);
  if (!partColumns.includes('demo_only')) db.exec('ALTER TABLE spare_parts ADD COLUMN demo_only INTEGER NOT NULL DEFAULT 0');
  db.exec(`
    CREATE TABLE IF NOT EXISTS spare_discount_requests (
      id TEXT PRIMARY KEY,
      service_complaint_id TEXT NOT NULL,
      lead_id TEXT NOT NULL,
      customer_state TEXT,
      part_id TEXT NOT NULL,
      qty INTEGER NOT NULL,
      list_unit_price REAL NOT NULL,
      requested_discount_pct REAL NOT NULL,
      engineer_limit_pct REAL NOT NULL,
      state_head_limit_pct REAL NOT NULL,
      offered_discount_pct REAL,
      status TEXT NOT NULL,
      requested_by INTEGER NOT NULL,
      state_head_id INTEGER,
      state_head_decision_by INTEGER,
      state_head_decided_at INTEGER,
      super_admin_decision_by INTEGER,
      super_admin_decided_at INTEGER,
      customer_response TEXT,
      customer_response_note TEXT,
      escalation_reason TEXT,
      decision_note TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY(service_complaint_id) REFERENCES service_complaints(id),
      FOREIGN KEY(lead_id) REFERENCES leads(id),
      FOREIGN KEY(part_id) REFERENCES spare_parts(id),
      FOREIGN KEY(requested_by) REFERENCES users(id),
      FOREIGN KEY(state_head_id) REFERENCES users(id),
      FOREIGN KEY(state_head_decision_by) REFERENCES users(id),
      FOREIGN KEY(super_admin_decision_by) REFERENCES users(id)
    );
    CREATE TABLE IF NOT EXISTS spare_discount_request_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id TEXT NOT NULL,
      actor_id INTEGER NOT NULL,
      event_type TEXT NOT NULL,
      from_status TEXT,
      to_status TEXT NOT NULL,
      discount_pct REAL,
      note TEXT,
      created_at INTEGER NOT NULL,
      FOREIGN KEY(request_id) REFERENCES spare_discount_requests(id),
      FOREIGN KEY(actor_id) REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS idx_spare_discount_requests_requester ON spare_discount_requests(requested_by, created_at);
    CREATE INDEX IF NOT EXISTS idx_spare_discount_requests_state_status ON spare_discount_requests(customer_state, status, created_at);
    CREATE INDEX IF NOT EXISTS idx_spare_discount_events_request ON spare_discount_request_events(request_id, created_at);
  `);
  ready = true;
}

function getPolicy() {
  ensureSchema();
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(POLICY_KEY);
  if (!row) return { ...DEFAULT_POLICY };
  let saved;
  try { saved = JSON.parse(row.value); } catch (err) {
    console.error('[spare-discounts] invalid saved policy JSON', err.message);
    return { ...DEFAULT_POLICY };
  }
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) {
    console.error('[spare-discounts] saved policy is not an object; using safe defaults');
    return { ...DEFAULT_POLICY };
  }
  const values = {};
  for (const key of Object.keys(DEFAULT_POLICY)) {
    const value = Number(saved[key]);
    values[key] = Number.isFinite(value) && value >= 0 && value <= 100 ? value : DEFAULT_POLICY[key];
  }
  if (values.engineer_max_pct > values.state_head_max_pct || values.state_head_max_pct > values.super_admin_max_pct) {
    console.error('[spare-discounts] saved policy limits are inconsistent; using safe defaults');
    return { ...DEFAULT_POLICY };
  }
  return values;
}

function validatePolicy(input) {
  const current = getPolicy();
  const next = { ...current };
  for (const key of Object.keys(DEFAULT_POLICY)) {
    if (input[key] === undefined) continue;
    const value = Number(input[key]);
    if (!Number.isFinite(value) || value < 0 || value > 100) {
      const err = new Error(`${key} must be between 0 and 100`);
      err.status = 400;
      throw err;
    }
    next[key] = Math.round(value * 100) / 100;
  }
  if (next.engineer_max_pct > next.state_head_max_pct || next.state_head_max_pct > next.super_admin_max_pct) {
    const err = new Error('Discount limits must be ordered: Service Engineer ≤ State Head ≤ Super Admin.');
    err.status = 400;
    throw err;
  }
  return { current, next };
}

function savePolicy(user, input) {
  const { current, next } = validatePolicy(input);
  const now = Date.now();
  db.prepare(`INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
    .run(POLICY_KEY, JSON.stringify(next), user.id, now);
  return { current, next, updated_at: now };
}

const DEMO_PARTS = Object.freeze([
  { id: 'DEMO-SP-0001', name: 'Demo Sealing Gasket', sku: 'DEMO-SG-001', unit: 'pcs', unit_price: 850, stock_qty: 25, reorder_level: 5 },
  { id: 'DEMO-SP-0002', name: 'Demo Sealing Jaw Heater', sku: 'DEMO-SJH-002', unit: 'pcs', unit_price: 3500, stock_qty: 8, reorder_level: 2 },
  { id: 'DEMO-SP-0003', name: 'Demo Proximity Sensor', sku: 'DEMO-PS-003', unit: 'pcs', unit_price: 2400, stock_qty: 12, reorder_level: 3 },
]);

function seedDemoCatalog() {
  ensureSchema();
  const inventory = require('./inventory');
  const insert = db.prepare(`INSERT OR IGNORE INTO spare_parts
    (id, name, sku, unit, stock_qty, reorder_level, unit_price, demo_only, created_at)
    VALUES (?, ?, ?, ?, 0, ?, ?, 1, ?)`);
  const seed = db.transaction(() => {
    for (const part of DEMO_PARTS) {
      const existed = !!db.prepare('SELECT id FROM spare_parts WHERE id = ?').get(part.id);
      insert.run(part.id, part.name, part.sku, part.unit, part.reorder_level, part.unit_price, Date.now());
      if (!existed && part.stock_qty > 0) {
        inventory.postMovement(null, part.id, part.stock_qty, 'opening', {
          refType: 'demo_catalog_seed',
          refId: part.id,
          notes: 'Development-only illustrative opening stock',
        });
      }
    }
  });
  seed();
  return DEMO_PARTS.map((part) => ({ ...part, demo_only: true }));
}

module.exports = { POLICY_KEY, DEFAULT_POLICY, DEMO_PARTS, ensureSchema, getPolicy, validatePolicy, savePolicy, seedDemoCatalog };
