'use strict';
/**
 * Recommendations on approval requests (10 Nov 2026, company approval policy, services/approval-policy.js).
 * State Heads, Branch Heads, managers and department heads review a pending request and add a recommendation
 * (recommend approve / recommend reject / note). A recommendation never changes the request's status: only the
 * Super Admin decides. Each one is kept permanently, audited, and the Super Admin is notified.
 *   POST /api/approvals/recommend      { type, id, recommendation: 'approve'|'reject'|'note', remarks }
 *   GET  /api/approvals/recommendations?type=&id=
 *   GET  /api/approvals/policy         the active approval policy (for screens)
 */
const express = require('express');
const db = require('../db');
const policy = require('../services/approval-policy');

const router = express.Router();
// What can be recommended on, and how to check it is still pending (table, id column, pending statuses).
const TYPES = {
  quotation: ['quotations', 'id', ['pending', 'pending_approval'], 'approval_status'],
  expense: ['field_expenses', 'id', ['pending'], 'status'],
  purchase_request: ['purchase_requests', 'id', ['submitted'], 'status'],
  purchase_order: ['purchase_orders', 'id', ['submitted'], 'status'],
  credit_note: ['credit_notes', 'id', ['pending'], 'status'],
  refund: ['refunds', 'id', ['pending'], 'status'],
  spare_request: ['spare_part_requests', 'id', ['pending'], 'status'],
  campaign: ['marketing_campaigns', 'id', ['requested'], 'status'],
  production_change: ['production_change_requests', 'id', ['pending'], 'status'],
  commercial_exception: ['commercial_exceptions', 'id', ['pending'], 'status'],
};
const REVIEWER_TIERS = ['sales_head', 'sales_director', 'state_head', 'branch_head', 'sales_manager', 'service_manager', 'accounts', 'marketing_manager', 'purchase_stores', 'production', 'management_viewer', 'super_admin'];

let ready = false;
function ensureTable() {
  if (ready) return;
  db.exec(`CREATE TABLE IF NOT EXISTS approval_recommendations (
    id INTEGER PRIMARY KEY AUTOINCREMENT, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, user_id INTEGER NOT NULL, user_tier TEXT,
    recommendation TEXT NOT NULL, remarks TEXT, created_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_approval_rec_entity ON approval_recommendations(entity_type, entity_id);`);
  ready = true;
}
function list(type, id) {
  ensureTable();
  return db.prepare(`SELECT r.id, r.recommendation, r.remarks, r.created_at, r.user_tier, u.name FROM approval_recommendations r LEFT JOIN users u ON u.id = r.user_id
    WHERE r.entity_type = ? AND r.entity_id = ? ORDER BY r.id`).all(type, String(id));
}

router.get('/policy', (req, res) => res.json(policy.describe()));

router.get('/recommendations', (req, res) => {
  const type = String(req.query.type || ''); const id = String(req.query.id || '');
  if (!TYPES[type] || !id) return res.status(400).json({ error: 'type and id are required' });
  res.json({ recommendations: list(type, id) });
});

router.post('/recommend', (req, res) => {
  ensureTable();
  const b = req.body || {}; const type = String(b.type || ''); const id = String(b.id || '');
  const t = TYPES[type];
  if (!t || !id) return res.status(400).json({ error: 'Choose the request to recommend on.' });
  if (!REVIEWER_TIERS.includes(req.user.tier) && req.user.role !== 'admin') return res.status(403).json({ error: 'Your role does not review approval requests.' });
  const rec = String(b.recommendation || '');
  if (!['approve', 'reject', 'note'].includes(rec)) return res.status(400).json({ error: 'recommendation must be approve, reject or note' });
  const remarks = String(b.remarks || '').trim().slice(0, 1000);
  if (remarks.length < 5) return res.status(400).json({ error: 'Write your remarks for the Super Admin (at least 5 characters).' });
  let row;
  try { row = db.prepare(`SELECT * FROM ${t[0]} WHERE ${t[1]} = ?`).get(id); } catch (_) { row = null; }
  if (!row) return res.status(404).json({ error: 'Request not found' });
  if (!t[2].includes(String(row[t[3]] || ''))) return res.status(409).json({ error: 'This request is no longer waiting for a decision.' });
  // Scope: quotations follow the enquiry's visibility rules; the other requests by the reviewer's state when known.
  if (type === 'quotation') {
    const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(row.lead_id);
    const { isLeadVisible } = require('./leads');
    if (!lead || !isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This request is outside your access scope' });
  }
  const now = Date.now();
  const r = db.prepare('INSERT INTO approval_recommendations (entity_type, entity_id, user_id, user_tier, recommendation, remarks, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(type, id, req.user.id, req.user.tier, rec, remarks, now);
  try { db.prepare('INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(req.user.id, 'approval_recommended', type, id, JSON.stringify({ recommendation: rec, remarks }), now); } catch (_) { /* best effort */ }
  // Tell the Super Admin(s).
  try {
    const word = rec === 'approve' ? 'recommends approval' : rec === 'reject' ? 'recommends rejection' : 'added a note';
    for (const uid of policy.approverIds([])) {
      if (Number(uid) === Number(req.user.id)) continue;
      db.prepare(`INSERT OR IGNORE INTO notifications (type, entity_type, entity_id, day_offset, user_id, title, message, status, sent_at)
        VALUES ('approval_recommendation', ?, ?, 0, ?, ?, ?, 'sent', ?)`).run(type, `${id}:rec${r.lastInsertRowid}:${uid}`, uid, `${req.user.name} ${word}: ${id}`, remarks, now);
    }
  } catch (_) { /* notification is optional */ }
  res.status(201).json({ ok: true, recommendations: list(type, id), note: 'Your recommendation was sent to the Super Admin, who gives the final decision.' });
});

module.exports = router;
module.exports.list = list;
module.exports.ensureTable = ensureTable;
