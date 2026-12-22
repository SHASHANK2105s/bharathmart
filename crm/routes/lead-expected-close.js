'use strict';
/**
 * Expected order (closing) date on an enquiry (7 Nov 2026, gap analysis: MNC CRMs forecast by expected close date).
 * Mounted at /api/leads/:leadId/expected-close.
 *   PUT { date: 'YYYY-MM-DD' | null }  enquiry create or edit permission + the enquiry in the user's scope.
 * The date is today or later (up to 3 years ahead); null clears it. Audited and shown on the enquiry's activity.
 * The forecast report (routes/reports.js forecast-pipeline) groups open quotations by this month.
 */
const express = require('express');
const db = require('../db');
const { requireModulePermission } = require('../middleware/auth');
const { requireControlCentreContext } = require('../services/rbac-discount-engine');

const router = express.Router({ mergeParams: true });
router.use(requireControlCentreContext({ enquiries_leads: 'sales.enquiries' }));

let ready = false;
function ensureColumn() {
  if (ready) return;
  const cols = db.prepare('PRAGMA table_info(leads)').all().map((c) => c.name);
  if (!cols.includes('expected_close_date')) db.exec('ALTER TABLE leads ADD COLUMN expected_close_date TEXT');
  ready = true;
}
function todayIst(now = Date.now()) { return new Date(now + 5.5 * 3600 * 1000).toISOString().slice(0, 10); }

router.put('/', requireModulePermission('enquiries_leads', ['C', 'E']), (req, res) => {
  ensureColumn();
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.leadId);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  const { isLeadVisible } = require('./leads');
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });
  if (['won', 'lost'].includes(lead.status)) return res.status(409).json({ error: 'This enquiry is already closed.' });
  const raw = (req.body || {}).date;
  let date = null;
  if (raw !== null && raw !== undefined && String(raw).trim() !== '') {
    date = String(raw).trim();
    const d = new Date(`${date}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== date) return res.status(400).json({ error: 'Enter the date as YYYY-MM-DD.' });
    const today = todayIst();
    const max = new Date(Date.parse(`${today}T00:00:00Z`) + 3 * 366 * 86400000).toISOString().slice(0, 10);
    if (date < today) return res.status(400).json({ error: 'The expected order date cannot be in the past.' });
    if (date > max) return res.status(400).json({ error: 'The expected order date can be at most 3 years ahead.' });
  }
  const before = lead.expected_close_date || null;
  db.prepare('UPDATE leads SET expected_close_date = ? WHERE id = ?').run(date, lead.id);
  try { db.prepare('INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(req.user.id, 'lead_expected_close_set', 'lead', lead.id, JSON.stringify({ from: before, to: date }), Date.now()); } catch (_) { /* best effort */ }
  try { require('../services/lead-activity').recordLeadActivity({ leadId: lead.id, eventType: 'expected_close_set', userId: req.user.id, channel: 'CRM', notes: date ? `Expected order date: ${date}` : 'Expected order date cleared' }); } catch (_) { /* optional */ }
  res.json({ id: lead.id, expected_close_date: date });
});

// Lead score (7 Nov 2026, services/lead-scoring.js), mounted separately at /api/leads/:leadId/score.
const scoreRouter = express.Router({ mergeParams: true });
scoreRouter.use(requireControlCentreContext({ enquiries_leads: 'sales.enquiries' }));
scoreRouter.get('/', requireModulePermission('enquiries_leads', 'V'), (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.leadId);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  const { isLeadVisible } = require('./leads');
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This lead is outside your access scope' });
  res.json(require('../services/lead-scoring').scoreLead(lead));
});

module.exports = router;
module.exports.scoreRouter = scoreRouter;
module.exports.ensureColumn = ensureColumn;
module.exports.todayIst = todayIst;
