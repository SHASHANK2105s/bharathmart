'use strict';
// 9 Dec 2026: Field visits for Sales Engineers require a saved customer requirement first. Read both the newer
// structured sheet and older TIDS columns so this safety rule does not strand enquiries with existing notes.
const db = require('../db');

function hasCustomerRequirement(leadId) {
  // Support databases created before the structured requirement fields were added.
  // A fixed SELECT of optional columns would throw and break unrelated workflows
  // (for example, the customer asks for a quotation before any requirement is saved).
  const available = new Set(db.prepare('PRAGMA table_info(technical_data)').all().map((column) => column.name));
  const fields = ['machine_requirement', 'product_sample_details', 'filling_range', 'speed_ppm', 'capacity_requirement', 'technical_input', 'requirement_form']
    .filter((field) => available.has(field));
  if (!available.has('lead_id') || fields.length === 0) return false;
  const order = available.has('created_at') ? ' ORDER BY created_at DESC' : '';
  const rows = db.prepare(`SELECT ${fields.map((field) => `\`${field}\``).join(', ')} FROM technical_data WHERE lead_id = ?${order}`).all(String(leadId || ''));
  return rows.some((row) => {
    let req = null;
    try { req = JSON.parse(row.machine_requirement || 'null'); } catch (_) { req = null; }
    if (req && typeof req === 'object' && !Array.isArray(req)) {
      const sizes = Array.isArray(req.pack_sizes) && req.pack_sizes.some((x) => Number(x && x.size) > 0);
      if (req.product_type || sizes || Number(req.pack_size) > 0 || Number(req.output_value) > 0 || Number(req.speed_ppm) > 0 || String(req.model_asked || '').trim()) return true;
    }
    return ['product_sample_details', 'filling_range', 'speed_ppm', 'capacity_requirement', 'technical_input', 'requirement_form']
      .some((key) => String(row[key] || '').trim().length >= 3);
  });
}

module.exports = { hasCustomerRequirement };
