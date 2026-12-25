'use strict';
// Controls over the Sales Engineer panel (19 Dec 2026, services/se-control.js). The service decides role and area.
// GET  /api/se-control                    managers and Super Admin: their engineers; IT: is the panel working
// GET  /api/se-control/:id                one engineer's plan for today
// POST /api/se-control/:id/priority       { key, on, reason } put one customer first for today
// POST /api/se-control/:id/note           { text } a note to the engineer's bell
const express = require('express');
const { requireAuth, requirePasswordChanged } = require('../middleware/auth');
const svc = require('../services/se-control');
const router = express.Router();
router.use(requireAuth, requirePasswordChanged);
const send = (res, fn, what) => {
  try { res.json(fn()); } catch (e) { if (e.status) return res.status(e.status).json({ error: e.message }); console.error('[se-control]', e); res.status(500).json({ error: `Could not ${what}` }); }
};
router.get('/', (req, res) => send(res, () => svc.overview(req.user, req.query), 'load the Sales Engineers'));
router.get('/:id', (req, res) => send(res, () => svc.memberPlan(req.user, req.params.id), 'load the plan'));
router.post('/:id/priority', (req, res) => send(res, () => svc.setPriority(req.user, req.params.id, req.body || {}), 'change the order'));
router.post('/:id/note', (req, res) => send(res, () => svc.sendNote(req.user, req.params.id, req.body || {}), 'send the note'));
module.exports = router;
