'use strict';
// GET /api/se-workboard              the signed-in engineer's My Day counters and work queue (services/se-workboard.js). Own data only.
// 18 Dec 2026 (Sales Engineer Batch 4, services/se-day-plan.js):
// GET  /api/se-workboard/plan         today's plan, in order and with times (own)
// POST /api/se-workboard/plan/move    { key, position: first | later | auto } (own, today only)
// GET  /api/se-workboard/day          today's summary so far, or the one saved at check-out (own)
// PUT  /api/se-workboard/day/note     { note } optional note on the saved summary (own)
// GET  /api/se-workboard/quotation-call/:leadId   the next quotation follow-up day of one customer
// GET  /api/se-workboard/team[/:id]   managers, read-only, people in their own area only
const express = require('express');
const { requireAuth } = require('../middleware/auth');
const router = express.Router();
router.use(requireAuth);
const dayPlan = require('../services/se-day-plan');
const send = (res, fn, what) => {
  try { res.json(fn()); } catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); console.error('[se-workboard]', e); res.status(500).json({ error: `Could not ${what}` }); }
};
const own = (req) => { if (!dayPlan.isSe(req.user)) { const e = new Error('The day plan is for Sales Engineers'); e.status = 403; throw e; } return req.user; };
router.get('/', (req, res) => send(res, () => require('../services/se-workboard').board(req.user), 'load your work for today'));
router.get('/plan', (req, res) => send(res, () => dayPlan.plan(own(req)), 'load your plan for today'));
router.post('/plan/move', (req, res) => send(res, () => dayPlan.move(own(req), req.body || {}), 'change the order'));
router.get('/day', (req, res) => send(res, () => {
  const u = own(req); if (!dayPlan.enabled()) return { enabled: false };
  const now = dayPlan.summarise(u); const saved = dayPlan.getSummary(u.id, now.date);
  return { enabled: true, saved: !!saved, summary: saved || now };
}, 'load your day summary'));
router.put('/day/note', (req, res) => send(res, () => ({ saved: true, summary: dayPlan.saveNote(own(req), req.body || {}) }), 'save the note'));
router.get('/quotation-call/:leadId', (req, res) => send(res, () => {
  const db = require('../db'); const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(req.params.leadId);
  if (!lead || !require('./leads').isLeadVisible(lead, req.user)) { const e = new Error('Enquiry not found'); e.status = 404; throw e; }
  return { next: dayPlan.nextQuotationCall(lead.id, Date.now(), lead.owner_id) };
}, 'load the quotation follow-up'));
router.get('/team', (req, res) => send(res, () => dayPlan.team(req.user, req.query), 'load the team plan'));
router.get('/team/:id', (req, res) => send(res, () => dayPlan.memberPlan(req.user, req.params.id, req.query), 'load the plan'));
module.exports = router;
