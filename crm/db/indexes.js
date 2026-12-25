'use strict';
/**
 * Indexes for lookups made once per record in lists (21 Dec 2026, acceptance load test). Additive only: no data or rule
 * changes, and an older version of the CRM runs on the same file. A table that its service has not created yet is skipped
 * and gets its index at the next start.
 */
const INDEXES = [
  ['quotation_sends', 'quotation_id'], ['quotation_files', 'quotation_id'], ['quotation_discount_approvals', 'lead_id'],
  ['order_payment_plan', 'order_id'], ['payment_reports', 'order_id'], ['order_approval_files', 'order_id'], ['production_units', 'order_id'],
  ['amc_files', 'amc_id'], ['amc_renewal_reminders', 'amc_id'], ['service_complaints', 'lead_id'], ['spare_part_requests', 'order_id'],
  ['technical_data', 'lead_id'], ['technical_data_files', 'lead_id'], ['notifications', 'user_id'], ['notifications', 'entity_id'],
  ['outbound_messages', 'entity_id'], ['feedback_requests', 'entity_id'], ['lead_location_verifications', 'lead_id'],
];

function ensureIndexes(db) {
  for (const [table, column] of INDEXES) {
    try {
      const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
      if (cols.includes(column)) db.exec(`CREATE INDEX IF NOT EXISTS idx_perf_${table}_${column} ON ${table}(${column})`);
    } catch (e) { console.warn(`[indexes] ${table}.${column}: ${e.message}`); }
  }
}

module.exports = { ensureIndexes };
